// Free mode: the learner writes the whole character, then everything is graded at once.
import { feedback, finish } from './checks';
import { bboxFrame, fitAffine, IDENTITY, mapStroke } from './frame';
import { meanAligned } from './geometry';
import { gradeWithRelations } from './guided';
import { hungarian } from './hungarian';
import { characterNotes } from './notes';
import type { Feedback, Frame, GradeOptions, Point, Reference, StrokeGrade, TimedPoint } from './types';

/** Above this matching cost (reference units) a learner stroke is treated as extra, or a reference stroke as missing. */
const UNMATCHED_COST = 300;

export interface FreeResult {
  /** For each learner stroke, the reference stroke it was matched to (null for an extra stroke). */
  assignment: (number | null)[];
  /** For each learner stroke, its grade (an extra stroke gets a wrong grade with id 'extra'). */
  grades: (StrokeGrade | null)[];
  /** Reference strokes nobody wrote. */
  missing: number[];
  orderIssues: Feedback[];
  /** Learner strokes that match no reference stroke. */
  extra: number[];
  frame: Frame;
  notes: Feedback[];
  /**
   * The reader's verdict on the whole attempt: whether it reads as the character, written by the rules.
   * `issues` are every failing reader check of a matched stroke, the order issues, and one entry per
   * missing and per extra stroke; `reads` is true when there are none.
   */
  reader: { reads: boolean; issues: Feedback[] };
}

function assign(ref: Reference, strokes: TimedPoint[][], frame: Frame): (number | null)[] {
  const n = Math.max(ref.strokes.length, strokes.length);
  const cost = Array.from({ length: n }, (_, u) => Array.from({ length: n }, (__, r) => {
    const user = strokes[u], target = ref.strokes[r];
    if (!user || !target || user.length === 0) return UNMATCHED_COST;
    const inRef = mapStroke(frame, user, 'toRef');
    return Math.min(meanAligned(inRef, target.median), meanAligned([...inRef].reverse(), target.median));
  }));
  const rows = hungarian(cost);
  return strokes.map((_, u) => {
    const r = rows[u]!;
    return r < ref.strokes.length && cost[u]![r]! < UNMATCHED_COST ? r : null;
  });
}

export function gradeFree(ref: Reference, strokes: TimedPoint[][], opts: GradeOptions): FreeResult {
  const drawn = strokes.filter((s) => s.length > 0);
  let frame = drawn.length ? bboxFrame(ref.strokes.map((s) => s.median), drawn) : IDENTITY;
  let assignment = assign(ref, strokes, frame);
  // Pair each stroke the way round that fits best, so a reversed stroke doesn't skew the frame.
  const oriented = (u: number, r: number): Point[] => {
    const user = strokes[u]!, target = ref.strokes[r]!.median;
    const inRef = mapStroke(frame, user, 'toRef');
    return meanAligned([...inRef].reverse(), target) < meanAligned(inRef, target) ? [...user].reverse() : user;
  };
  const pairs = () => assignment.flatMap((r, u) => (r === null ? [] : [{ ref: ref.strokes[r]!.median, user: oriented(u, r) }]));
  if (pairs().length) {
    frame = fitAffine(pairs());
    assignment = assign(ref, strokes, frame);
    if (pairs().length) frame = fitAffine(pairs());
  }

  // Relationship checks see each stroke the right way round; a reversed stroke is reported by its direction check.
  const userByRef: (Point[] | null)[] = ref.strokes.map(() => null);
  assignment.forEach((r, u) => { if (r !== null) userByRef[r] = oriented(u, r); });

  const grades = strokes.map((s, u) => {
    const r = assignment[u];
    if (r === null || r === undefined) {
      return finish(-1, [{
        check: 'wrongStroke', role: 'reader', severity: 'wrong', score: 0, feedback: feedback('extra', 'wrong', s[0] ?? null),
      }]);
    }
    return gradeWithRelations(ref, r, s, userByRef, frame, true, opts);
  });

  const orderIssues: Feedback[] = [];
  const order = assignment.flatMap((r, u) => (r === null ? [] : [{ r, u }]));
  for (let i = 1; i < order.length; i++) {
    const a = order[i - 1]!, b = order[i]!;
    if (b.r < a.r) {
      orderIssues.push(feedback('order', 'wrong', strokes[b.u]![0] ?? null,
        { n: Math.min(a.r, b.r) + 1, m: Math.max(a.r, b.r) + 1 }));
    }
  }

  const missing = ref.strokes.map((_, r) => r).filter((r) => !assignment.includes(r));
  const extra = assignment.flatMap((r, u) => (r === null ? [u] : []));
  const issues: Feedback[] = [
    ...grades.flatMap((g, u) => (assignment[u] === null ? [] : g.checks.flatMap((c) =>
      c.role === 'reader' && c.severity === 'wrong' && c.feedback ? [c.feedback] : []))),
    ...orderIssues,
    ...missing.map((r) => feedback('missing', 'wrong', mapStroke(frame, [ref.strokes[r]!.median[0]!], 'toUser')[0]!, { n: r + 1 })),
    ...extra.map((u) => feedback('extra', 'wrong', strokes[u]![0] ?? null)),
  ];

  return {
    assignment, grades, missing, orderIssues, extra, frame, notes: characterNotes(ref, frame),
    reader: { reads: issues.length === 0, issues },
  };
}
