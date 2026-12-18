// The practice page: choose a character, write it, see how the grader judges each stroke.
import {
  characterNotes, endNotes, gradeFree, gradeGuidedStroke, hintPath, IDENTITY, mapStroke, startGuided,
  type Feedback, type Frame, type GuidedState, type Reference, type Severity, type StrokeGrade, type TimedPoint,
} from '../grader/index';
import { downloadAttempt } from './attempt';
import { compactFrame, compactGrade, compactPoints, logEvent } from './log';
import { flag, loadCharacter, randomCharacter } from './data';
import { renderDebug } from './debug';
import { buzz } from './haptics';
import { animateReplay, clear, drawOutlines, fadeOut, flashHint, setSeverity, showNote, showOverlay } from './render';
import { attachSurface } from './surface';

const $ = <T extends Element>(sel: string) => document.querySelector(sel) as T;
const svg = $<SVGSVGElement>('svg#surface');
const g = {
  outline: $<SVGGElement>('#g-outline'), overlay: $<SVGGElement>('#g-overlay'), ink: $<SVGGElement>('#g-ink'),
  hint: $<SVGGElement>('#g-hint'), notes: $<SVGGElement>('#g-notes'),
};
const ui = {
  form: $<HTMLFormElement>('#char-form'), input: $<HTMLInputElement>('#char-input'),
  random: $<HTMLButtonElement>('#random'), mode: $<HTMLSelectElement>('#mode'),
  strictness: $<HTMLInputElement>('#strictness'), outline: $<HTMLInputElement>('#outline'),
  hint: $<HTMLButtonElement>('#hint'), done: $<HTMLButtonElement>('#done'), replay: $<HTMLButtonElement>('#replay'),
  retry: $<HTMLButtonElement>('#retry'), next: $<HTMLButtonElement>('#next'),
  debugToggle: $<HTMLButtonElement>('#debug-toggle'), debug: $<HTMLElement>('#debug'),
  save: $<HTMLButtonElement>('#save-attempt'), flag: $<HTMLButtonElement>('#flag'),
  flagBox: $<HTMLElement>('#flag-box'), flagNote: $<HTMLInputElement>('#flag-note'),
  flagConfirm: $<HTMLButtonElement>('#flag-confirm'), message: $<HTMLElement>('#message'),
};

type Mode = 'guided' | 'free';

/** `undone`: an accepted stroke taken back (written before the stroke that comes first); its ink is gone. */
interface Drawn { points: TimedPoint[]; path: SVGPathElement; grade: StrokeGrade | null; label: Severity | null; undone?: boolean }

const state = {
  ref: null as Reference | null,
  mode: 'guided' as Mode,
  guided: null as GuidedState | null,
  drawn: [] as Drawn[],
  finished: false,
  freeFrame: null as Frame | null,
  lastChecks: [] as StrokeGrade['checks'],
  characterLabel: null as Severity | null,
  loadToken: 0,
};

const strictness = () => Number(ui.strictness.value);
const say = (text: string) => { ui.message.textContent = text; };

function strokePrompt(): void {
  const { ref, guided } = state;
  if (!ref || !guided) return;
  say(`${ref.character} — stroke ${Math.min(guided.current + 1, ref.strokes.length)} of ${ref.strokes.length}`);
}

function reset(): void {
  const { ref } = state;
  for (const group of [g.overlay, g.ink, g.hint, g.notes]) clear(group);
  state.drawn = [];
  state.finished = false;
  state.freeFrame = null;
  state.lastChecks = [];
  state.characterLabel = null;
  state.guided = ref ? startGuided(ref) : null;
  ui.done.hidden = state.mode !== 'free';
  ui.hint.hidden = state.mode !== 'guided';
  ui.replay.hidden = true;
  if (ref && ui.outline.checked) drawOutlines(g.outline, ref.outlines, IDENTITY);
  else clear(g.outline);
  if (ref) {
    if (state.mode === 'guided') strokePrompt();
    else say(`${ref.character} — write the whole character, then press Done`);
  }
  updateDebug();
}

async function show(input: string): Promise<boolean> {
  const token = ++state.loadToken;
  const ref = await loadCharacter(input);
  if (token !== state.loadToken) return true; // A newer request won.
  if (!ref) {
    say('Type a single Chinese character from the dataset');
    return false;
  }
  state.ref = ref;
  ui.input.value = ref.character;
  document.body.dataset.character = ref.character;
  reset();
  logEvent('load', { character: ref.character, mode: state.mode, strictness: strictness() });
  return true;
}

const showRandom = async () => { await show(await randomCharacter()); };

/**
 * The notes that end a character that reads, from its strokes' grades and its own notes. A note points at
 * its stroke: only the strokes whose findings made the notes get the quiet mark; other close strokes look ok.
 */
function showEndNotes(grades: (StrokeGrade | null)[], character: Feedback[]): Feedback[] {
  const shown = endNotes(grades.filter((gr) => gr && gr.severity !== 'wrong'), character);
  for (const d of state.drawn) {
    if (d.grade?.severity === 'close') setSeverity(d.path, d.grade.feedback && shown.includes(d.grade.feedback) ? 'close' : 'ok');
  }
  return shown;
}

function finishCharacter(): void {
  const { ref, guided } = state;
  if (!ref || !guided) return;
  state.finished = true;
  showOverlay(g.overlay, ref, guided.frame);
  const notes = showEndNotes(state.drawn.map((d) => (d.undone ? null : d.grade)), characterNotes(ref, guided.frame));
  say(notes.length ? notes.map((n) => n.text).join(' · ') : `${ref.character} — nicely done`);
  logEvent('finish', {
    character: ref.character, mode: 'guided', verdict: characterVerdict(), notes: notes.map((n) => n.id),
    frame: compactFrame(guided.frame), strokesDrawn: state.drawn.length,
  });
}

function onGuidedStroke(points: TimedPoint[], path: SVGPathElement, info: StrokeInfo): void {
  if (!state.guided || !state.ref) return;
  const before = state.guided;
  const res = gradeGuidedStroke(before, points, { strictness: strictness() });
  const { grade } = res;
  if (res.ignored) {
    // An accidental tap: its ink goes, and nothing else about the character changes.
    path.remove();
    logEvent('stroke', {
      character: state.ref.character, mode: 'guided', strictness: strictness(), strokeIndex: before.current,
      ...info, points: compactPoints(points), grade: null, ignored: true,
    });
    return;
  }
  logEvent('stroke', {
    character: state.ref.character, mode: 'guided', strictness: strictness(), strokeIndex: before.current,
    attempt: before.misses + 1, ...info, points: compactPoints(points), grade: compactGrade(grade),
    showHint: res.showHint, frame: compactFrame(before.frame), frameTrusted: before.frameTrusted,
  });
  state.drawn.push({ points, path, grade, label: null });
  state.lastChecks = grade.checks;
  clear(g.notes);
  // While writing, only a stop shows: a close stroke is drawn like an ok one, and stays silent.
  setSeverity(path, grade.severity === 'wrong' ? 'wrong' : 'ok');
  if (grade.severity === 'wrong') buzz('wrong');
  if (grade.severity === 'wrong') {
    // Only a real error speaks while writing; style findings wait for the end of the character.
    if (grade.feedback) showNote(g.notes, grade.feedback);
    fadeOut(path);
    if (res.rewound) {
      // Written before the stroke that comes first: that stroke goes too, and the learner writes both again.
      const prev = state.drawn.slice(0, -1).reverse().find((d) => !d.undone && d.grade && d.grade.severity !== 'wrong');
      if (prev) { prev.undone = true; fadeOut(prev.path); }
    }
    if (res.showHint) flashHint(g.hint, hintPath(res.state));
  }
  state.guided = res.state;
  if (res.done) finishCharacter();
  else if (grade.severity !== 'wrong' || res.rewound) strokePrompt();
  updateDebug();
}

type StrokeInfo = { pointerType: string; ended: string };

function onStroke(points: TimedPoint[], path: SVGPathElement, info: StrokeInfo): void {
  if (!state.ref) { path.remove(); return; }
  if (state.mode === 'guided') onGuidedStroke(points, path, info);
  else {
    logEvent('stroke', {
      character: state.ref.character, mode: 'free', strictness: strictness(), strokeIndex: state.drawn.length,
      ...info, points: compactPoints(points), grade: null,
    });
    setSeverity(path, 'ok');
    path.classList.remove('ok');
    state.drawn.push({ points, path, grade: null, label: null });
  }
}

/** Free mode: grade everything written so far. */
function gradeAll(): void {
  const { ref } = state;
  if (!ref || state.finished || state.drawn.length === 0) return;
  const res = gradeFree(ref, state.drawn.map((d) => d.points), { strictness: strictness() });
  clear(g.notes);
  state.drawn.forEach((d, u) => {
    const grade = res.grades[u] ?? null;
    d.grade = grade;
    if (!grade) { if (res.ignored.includes(u)) d.path.remove(); return; }
    setSeverity(d.path, grade.severity);
  });
  const worst = res.reader.reads ? (res.grades.some((gr) => gr?.severity === 'close') ? 'close' : 'ok') : 'wrong';
  buzz(worst);
  state.finished = true;
  state.freeFrame = res.frame;
  state.lastChecks = [];
  showOverlay(g.overlay, ref, res.frame);
  // A split stroke's pieces share one finding: pin each issue once.
  const seen = new Set<string>();
  const issues = res.reader.issues.filter((f) => !seen.has(f.text) && seen.add(f.text));
  // No notes while the character doesn't read: its close strokes look ok, and only the reader speaks.
  const shown = showEndNotes(res.reader.reads ? res.grades : [], res.reader.reads ? res.notes : []);
  if (res.reader.reads) {
    say([`${ref.character} reads well`, ...shown.map((n) => n.text)].join(' · '));
  } else {
    for (const f of issues) if (f.anchor) showNote(g.notes, f);
    say(issues.length ? issues.map((f) => f.text).join(' · ') : `${ref.character} — see the notes`);
  }
  logEvent('finish', {
    character: ref.character, mode: 'free', strictness: strictness(), verdict: worst, assignment: res.assignment,
    grades: res.grades.map(compactGrade), missing: res.missing, extra: res.extra, ignored: res.ignored,
    reads: res.reader.reads, readerIssues: issues.map((f) => f.id),
    orderIssues: res.orderIssues.map((f) => f.text), notes: shown.map((f) => f.id), frame: compactFrame(res.frame),
  });
  ui.done.hidden = true;
  ui.replay.hidden = false;
  updateDebug();
}

/** Replays the learner's strokes in the order drawn, then the reference strokes in the correct order. */
function replay(): void {
  const { ref } = state;
  if (!ref) return;
  const frame = state.freeFrame ?? state.guided?.frame ?? IDENTITY;
  animateReplay(g.ink, g.hint, state.drawn.map((d) => d.path), ref.strokes.map((s) => mapStroke(frame, s.median, 'toUser')));
}

/** The grader's verdict for the whole character so far: the worst of the strokes written. */
function characterVerdict(): Severity {
  const sev = state.drawn.map((d) => d.grade?.severity ?? 'ok');
  return sev.includes('wrong') ? 'wrong' : sev.includes('close') ? 'close' : 'ok';
}

function updateDebug(): void {
  if (ui.debug.hidden) return;
  const free = state.mode === 'free';
  const groups = free
    ? state.drawn.map((d, i) => ({ title: `Stroke ${i + 1}`, checks: d.grade?.checks ?? [] }))
    : [{ title: 'Last stroke', checks: state.lastChecks }];
  renderDebug(ui.debug, {
    groups,
    frame: (free ? state.freeFrame : state.guided?.frame) ?? IDENTITY,
    frameTrusted: free ? state.freeFrame !== null : state.guided?.frameTrusted ?? false,
    strictness: strictness(),
    strokes: state.drawn.map((d) => ({
      grader: d.grade?.severity ?? 'ok', label: d.label ?? d.grade?.severity ?? 'ok', message: d.grade?.feedback?.text ?? '',
    })),
    character: state.drawn.length ? { grader: characterVerdict(), label: state.characterLabel ?? characterVerdict() } : null,
  }, {
    onLabel: (i, s) => {
      const d = state.drawn[i];
      if (d) d.label = s;
      logEvent('label', { character: state.ref?.character, strokeIndex: i, grader: d?.grade?.severity ?? null, label: s });
    },
    onCharacterLabel: (s) => {
      state.characterLabel = s;
      logEvent('label', { character: state.ref?.character, strokeIndex: null, grader: characterVerdict(), label: s });
    },
  });
}

attachSurface(svg, g.ink, { onStroke, canDraw: () => state.ref !== null && !state.finished });

ui.form.addEventListener('submit', (e) => { e.preventDefault(); void show(ui.input.value); });
ui.random.addEventListener('click', () => void showRandom());
ui.next.addEventListener('click', () => void showRandom());
ui.retry.addEventListener('click', () => { logEvent('retry', { character: state.ref?.character, strokesDrawn: state.drawn.length }); reset(); });
ui.strictness.addEventListener('input', updateDebug);
ui.mode.addEventListener('change', () => { state.mode = ui.mode.value as Mode; reset(); });
ui.outline.addEventListener('change', () => {
  if (state.ref && ui.outline.checked) drawOutlines(g.outline, state.ref.outlines, IDENTITY);
  else clear(g.outline);
});
ui.done.addEventListener('click', gradeAll);
ui.replay.addEventListener('click', replay);
ui.hint.addEventListener('click', () => {
  if (state.guided && !state.finished) {
    logEvent('hint', { character: state.ref?.character, strokeIndex: state.guided.current, requested: true });
    flashHint(g.hint, hintPath(state.guided));
  }
});
ui.debugToggle.addEventListener('click', () => { ui.debug.hidden = !ui.debug.hidden; updateDebug(); });
ui.save.addEventListener('click', () => {
  if (!state.ref) return;
  logEvent('save', { character: state.ref.character });
  downloadAttempt({
    character: state.ref.character,
    mode: state.mode,
    strictness: strictness(),
    strokes: state.drawn.map((d) => d.points),
    expected: {
      strokes: state.drawn.map((d) => {
        const severity = d.label ?? d.grade?.severity ?? 'ok';
        const id = d.grade?.feedback?.id;
        return id && severity === d.grade?.severity && severity !== 'ok' ? { severity, messageId: id } : { severity };
      }),
      character: state.characterLabel ?? characterVerdict(),
    },
  });
});
ui.flag.addEventListener('click', () => { ui.flagBox.hidden = !ui.flagBox.hidden; if (!ui.flagBox.hidden) ui.flagNote.focus(); });
ui.flagConfirm.addEventListener('click', () => {
  if (!state.ref) return;
  flag(state.ref.character, ui.flagNote.value.trim());
  logEvent('flag', { character: state.ref.character, note: ui.flagNote.value.trim() });
  ui.flagNote.value = '';
  ui.flagBox.hidden = true;
  void showRandom();
});

void showRandom();
