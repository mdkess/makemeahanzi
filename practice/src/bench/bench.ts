// Runs synthetic handwriting through the grader and reports how often it gets each case right.
import { gradeFree } from '../grader/free';
import { gradeGuidedStroke, startGuided } from '../grader/guided';
import type { GradeOptions, Reference, StrokeGrade, TimedPoint } from '../grader/types';
import { mulberry32 } from './rng';
import { gradeEveryStroke } from './replay';
import {
  addCrossing, addHook, crossToTee, dropHook, extraStroke, omitStroke, removeCrossing, reverseStroke, shiftStart,
  shorten, swapOrder, touchToGap, writeCharacter, wrongStrokeMistake, joinStrokes, splitStroke, writeVaried,
  NATURAL_VARIATION, type Mistake,
} from './synth';

export type Category =
  | 'correctGuided' | 'correctFree' | 'reverse' | 'dropHook' | 'shiftStart' | 'shorten' | 'crossToTee'
  | 'touchToGap' | 'swapOrder' | 'omitStroke' | 'extraStroke' | 'wrongStroke' | 'addCrossing' | 'removeCrossing'
  | 'addHook' | 'splitStroke' | 'joinStrokes' | 'stretched' | 'earlyMistake' | 'guidedPlaced';

export interface CategoryResult {
  n: number; hit: number; wrong: number;
  /** Why misses happened (message ids or labels), for diagnosis. */
  reasons: Record<string, number>;
  examples: string[];
  /** For correct writing: which "close" notes the learner would have seen, per stroke. */
  closeNotes: Record<string, number>;
}
export type BenchReport = Record<Category, CategoryResult>;

const CATEGORIES: Category[] = [
  'correctGuided', 'correctFree', 'reverse', 'dropHook', 'shiftStart', 'shorten', 'crossToTee', 'touchToGap',
  'swapOrder', 'omitStroke', 'extraStroke', 'wrongStroke', 'addCrossing', 'removeCrossing', 'addHook',
  'splitStroke', 'joinStrokes', 'stretched', 'earlyMistake', 'guidedPlaced',
];

/** Mistakes the instructor reports and the reader lets through: caught by a close note, never a stop. */
const INSTRUCTOR_CATEGORIES = ['shiftStart', 'shorten'] as const;
const isInstructorCategory = (c: Category): boolean => (INSTRUCTOR_CATEGORIES as readonly Category[]).includes(c);

const empty = (): CategoryResult => ({ n: 0, hit: 0, wrong: 0, reasons: {}, examples: [], closeNotes: {} });

function countCloseNotes(r: CategoryResult, grades: (StrokeGrade | null)[]) {
  for (const g of grades) {
    if (g?.severity === 'close' && g.feedback) r.closeNotes[g.feedback.id] = (r.closeNotes[g.feedback.id] ?? 0) + 1;
  }
}

function note(r: CategoryResult, hit: boolean, reason: string, example: string) {
  r.n++;
  if (hit) { r.hit++; return; }
  r.reasons[reason] = (r.reasons[reason] ?? 0) + 1;
  if (r.examples.length < 12) r.examples.push(example);
}

const failing = (g: StrokeGrade) => g.checks.filter((c) => c.severity === 'wrong').map((c) => c.feedback?.id ?? c.check);

/** Feeds strokes through Guided mode, stopping early if a stroke before `target` fails. */
function guided(ref: Reference, strokes: TimedPoint[][], opts: GradeOptions, target: number | null) {
  let state = startGuided(ref);
  const grades: StrokeGrade[] = [];
  for (let i = 0; i < strokes.length; i++) {
    const res = gradeGuidedStroke(state, strokes[i]!, opts);
    grades.push(res.grade);
    if (res.grade.severity === 'wrong' && i !== target) return { grades, failedAt: i };
    state = res.state;
  }
  return { grades, failedAt: null as number | null };
}

/** Writing a stretched, slanted, small, off-centre character: unusual, but it still reads. */
const STRETCHED = { ...NATURAL_VARIATION, aspect: 1.6, shear: 0.25, scale: [0.3, 1] as [number, number], offset: 250 };
/** Natural writing, small or large and anywhere in the box: guided mode must not stop it before its frame is trusted. */
const PLACED = { ...NATURAL_VARIATION, scale: [0.3, 1] as [number, number], offset: 250 };
/** How far the first stroke is moved and how much it is rescaled in the earlyMistake category. */
const EARLY_SHIFT = 90, EARLY_SCALE: [number, number] = [0.6, 1.3];

/** The same writing with its first stroke shifted and rescaled about its middle: the frame is fitted to a bad start. */
function shiftFirstStroke(strokes: TimedPoint[][], rand: () => number): TimedPoint[][] {
  const first = strokes[0]!;
  const c = first.reduce((a, p) => ({ x: a.x + p.x / first.length, y: a.y + p.y / first.length }), { x: 0, y: 0 });
  const k = EARLY_SCALE[0] + rand() * (EARLY_SCALE[1] - EARLY_SCALE[0]);
  const r = Math.sqrt(rand()) * EARLY_SHIFT, a = rand() * 2 * Math.PI;
  return [first.map((p) => ({
    ...p, x: c.x + (p.x - c.x) * k + r * Math.cos(a), y: c.y + (p.y - c.y) * k + r * Math.sin(a),
  })), ...strokes.slice(1)];
}

/** A failing reader check, named by what it checks and which stroke it is about (detail.stroke, if any). */
const failKey = (c: StrokeGrade['checks'][number]) => `${c.feedback?.id ?? c.check}@${c.detail?.stroke ?? ''}`;
const readerFailures = (g: StrokeGrade) => g.checks.filter((c) => c.severity === 'wrong');

/**
 * What a misplaced first stroke breaks beyond itself: the failures on later strokes that are not about
 * stroke 1 (a pair with a moved stroke may really break) and that the same writing unshifted does not have.
 */
function earlyFallout(ref: Reference, written: TimedPoint[][], rand: () => number, opts: GradeOptions): string[] {
  const shifted = gradeEveryStroke(ref, shiftFirstStroke(written, rand), opts);
  const plain = gradeEveryStroke(ref, written, opts);
  const out: string[] = [];
  for (let i = 1; i < shifted.length; i++) {
    const already = new Set(readerFailures(plain[i] ?? shifted[i]!).map(failKey));
    for (const c of readerFailures(shifted[i]!)) {
      if (c.detail?.stroke === 1) continue; // detail.stroke is 1-based: a pair or arrangement with the first stroke
      if (!already.has(failKey(c))) out.push(`${c.feedback?.id ?? c.check}@s${i + 1}`);
    }
  }
  return out;
}

export function runBench(chars: string[], refs: Map<string, Reference>, seed: number, opts: GradeOptions): BenchReport {
  const report = Object.fromEntries(CATEGORIES.map((c) => [c, empty()])) as BenchReport;
  const rand = mulberry32(seed);

  const guidedMistake = (cat: Category, ch: string, ref: Reference, m: Mistake | null) => {
    if (!m) return;
    const { grades, failedAt } = guided(ref, m.strokes.slice(0, m.target + 1), opts, m.target);
    if (failedAt !== null && failedAt !== m.target) {
      note(report[cat], false, `earlier stroke failed: ${failing(grades[failedAt]!).join('+')}`, `${ch} s${failedAt + 1}`);
      return;
    }
    const g = grades[m.target]!;
    if (cat === 'addHook') {
      const ok = g.checks.some((c) => c.feedback?.id === 'extraHook' && c.severity === 'close');
      note(report[cat], ok, `${g.severity}: ${failing(g).join('+') || 'no extraHook'}`, `${ch} s${m.target + 1}`);
      return;
    }
    if (cat === 'touchToGap') {
      if (g.severity === 'wrong') report[cat].wrong++;
      const ok = g.severity !== 'wrong' && g.checks.some((c) => c.feedback?.id === 'shouldTouch' && c.severity === 'close');
      note(report[cat], ok, g.severity === 'wrong' ? `wrong: ${failing(g).join('+')}` : 'no shouldTouch', `${ch} s${m.target + 1}`);
      return;
    }
    const expected = (c: StrokeGrade['checks'][number]) => [m.expect, ...(m.alsoAccept ?? [])].includes(c.feedback?.id ?? '');
    if (isInstructorCategory(cat)) {
      const ok = g.severity !== 'wrong' && g.checks.some((c) => c.severity === 'close' && expected(c));
      note(report[cat], ok, ok ? '' : g.severity === 'wrong' ? `wrong: ${failing(g).join('+')}` : `no ${m.expect}`, `${ch} s${m.target + 1}`);
      return;
    }
    const ok = g.severity === 'wrong' && g.checks.some((c) => c.severity === 'wrong' && expected(c));
    note(report[cat], ok, ok ? '' : `${g.severity}: ${failing(g).join('+') || 'none'}`, `${ch} s${m.target + 1}`);
  };

  for (const ch of chars) {
    const ref = refs.get(ch);
    if (!ref) continue;

    const correct = writeCharacter(ref, rand);
    const gres = guided(ref, correct, opts, null);
    countCloseNotes(report.correctGuided, gres.grades);
    note(report.correctGuided, gres.failedAt === null,
      gres.failedAt === null ? '' : failing(gres.grades[gres.failedAt]!).join('+'), `${ch} s${(gres.failedAt ?? 0) + 1}`);

    const free = gradeFree(ref, writeCharacter(ref, rand), opts);
    countCloseNotes(report.correctFree, free.grades);
    const freeBad = free.grades.flatMap((g, u) => (g && g.severity === 'wrong' ? [`s${u + 1}:${failing(g).join('+')}`] : []));
    const freeOk = free.reader.reads;
    note(report.correctFree, freeOk, freeOk ? '' : freeBad[0]?.split(':')[1] ??
      (free.orderIssues.length ? 'order' : free.missing.length ? 'missing' : 'extra'), `${ch} ${freeBad.join(' ')}`);

    guidedMistake('reverse', ch, ref, reverseStroke(ref, Math.floor(rand() * ref.strokes.length), rand));
    guidedMistake('dropHook', ch, ref, dropHook(ref, rand));
    guidedMistake('shiftStart', ch, ref, shiftStart(ref, rand, { styleOnly: true }));
    guidedMistake('shorten', ch, ref, shorten(ref, rand, { styleOnly: true }));
    guidedMistake('crossToTee', ch, ref, crossToTee(ref, rand));
    guidedMistake('touchToGap', ch, ref, touchToGap(ref, rand, opts.inkHalfWidth ?? 20));
    guidedMistake('wrongStroke', ch, ref, wrongStrokeMistake(ref, rand));
    guidedMistake('addCrossing', ch, ref, addCrossing(ref, rand));
    guidedMistake('removeCrossing', ch, ref, removeCrossing(ref, rand));
    guidedMistake('addHook', ch, ref, addHook(ref, rand));

    guidedMistake('splitStroke', ch, ref, splitStroke(ref, rand));
    guidedMistake('joinStrokes', ch, ref, joinStrokes(ref, rand));

    const stretched = gradeFree(ref, writeVaried(ref, rand, STRETCHED), opts);
    note(report.stretched, stretched.reader.reads, stretched.reader.issues.map((i) => i.id).join('+') || 'unread', ch);

    const fallout = earlyFallout(ref, writeVaried(ref, rand, NATURAL_VARIATION), rand, opts);
    note(report.earlyMistake, fallout.length === 0, fallout.map((f) => f.split('@')[0]).join('+'), `${ch} ${fallout.join(' ')}`);

    const sw = swapOrder(ref, rand);
    if (sw) {
      const r = gradeFree(ref, sw.strokes, opts);
      const want = `Strokes ${sw.target + 1} and ${sw.target + 2} are in the wrong order`;
      note(report.swapOrder, r.orderIssues.some((f) => f.text === want), r.orderIssues.map((f) => f.text).join('|') || 'none', ch);
    }
    const om = omitStroke(ref, rand);
    if (om) {
      const r = gradeFree(ref, om.strokes, opts);
      note(report.omitStroke, r.missing.includes(om.target), `missing=${r.missing.join(',')}`, `${ch} s${om.target + 1}`);
    }
    const ex = extraStroke(ref, rand);
    if (ex) {
      const r = gradeFree(ref, ex.strokes, opts);
      const ok = r.extra.length >= 1 && r.extra.every((u) => r.grades[u]?.severity === 'wrong');
      note(report.extraStroke, ok, `extra=${r.extra.join(',')}`, ch);
    }
  }

  // Drawn after every other category, so adding it moved none of their seeded rates.
  for (const ch of chars) {
    const ref = refs.get(ch);
    if (!ref) continue;
    const placed = guided(ref, writeVaried(ref, rand, PLACED), opts, null);
    note(report.guidedPlaced, placed.failedAt === null,
      placed.failedAt === null ? '' : failing(placed.grades[placed.failedAt]!).join('+'), `${ch} s${(placed.failedAt ?? 0) + 1}`);
  }
  return report;
}

export const rate = (r: CategoryResult) => (r.n ? r.hit / r.n : 1);
