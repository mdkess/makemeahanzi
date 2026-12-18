// Runs synthetic handwriting through the grader and reports how often it gets each case right.
import { gradeFree } from '../grader/free';
import { gradeGuidedStroke, startGuided } from '../grader/guided';
import type { GradeOptions, Reference, StrokeGrade, TimedPoint } from '../grader/types';
import { mulberry32 } from './rng';
import {
  addCrossing, addHook, crossToTee, dropHook, extraStroke, omitStroke, removeCrossing, reverseStroke, shiftStart,
  shorten, swapOrder, touchToGap, writeCharacter, wrongStrokeMistake, type Mistake,
} from './synth';

export type Category =
  | 'correctGuided' | 'correctFree' | 'reverse' | 'dropHook' | 'shiftStart' | 'shorten' | 'crossToTee'
  | 'touchToGap' | 'swapOrder' | 'omitStroke' | 'extraStroke' | 'wrongStroke' | 'addCrossing' | 'removeCrossing'
  | 'addHook';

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
  return report;
}

export const rate = (r: CategoryResult) => (r.n ? r.hit / r.n : 1);
