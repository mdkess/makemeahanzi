// Free mode: the learner writes the whole character, then everything is graded at once.
import { feedback, finish } from './checks';
import { bboxFrame, fitAffine, fitFrame, IDENTITY, mapStroke } from './frame';
import { isTap, joinedFinding, joinPoint, splitFinding, withFinding } from './continuity';
import { meanAligned } from './geometry';
import { aspectCheck, gradeWithRelations } from './guided';
import { hungarian } from './hungarian';
import { characterNotes } from './notes';
import { READER } from './reader';
import type { CheckResult, Feedback, Frame, GradeOptions, Point, Reference, StrokeGrade, TimedPoint } from './types';

/** Above this matching cost (reference units) a learner stroke is treated as extra, or a reference stroke as missing. */
const UNMATCHED_COST = 300;

export interface FreeResult {
  /** For each learner stroke, the reference stroke it was matched to (null for an extra stroke or a tap). */
  assignment: (number | null)[];
  /**
   * For each learner stroke, its grade: an extra stroke gets a wrong grade with id 'extra', a piece of a
   * split stroke a wrong grade with id 'splitStroke', and a tap null.
   */
  grades: (StrokeGrade | null)[];
  /** Reference strokes nobody wrote. */
  missing: number[];
  orderIssues: Feedback[];
  /** Learner strokes that match no reference stroke. */
  extra: number[];
  /** Taps: learner strokes too short to be strokes, left out of everything. */
  ignored: number[];
  /** Reference strokes written in pieces: the learner strokes that are its pieces, in drawing order. */
  split: { ref: number; strokes: number[] }[];
  /** Learner strokes that run two reference strokes together. */
  joined: { learner: number; refs: number[] }[];
  frame: Frame;
  notes: Feedback[];
  /**
   * The reader's verdict on the whole attempt: whether it reads as the character, written by the rules.
   * `issues` are every failing reader check of a matched stroke (including split and joined strokes), the
   * order issues, and one entry per missing and per extra stroke; `reads` is true when there are none.
   */
  reader: { reads: boolean; issues: Feedback[] };
}

/** How well a learner stroke fits a reference path, either way round (reference units). */
function fitCost(frame: Frame, user: Point[], target: Point[]): number {
  const inRef = mapStroke(frame, user, 'toRef');
  return Math.min(meanAligned(inRef, target), meanAligned([...inRef].reverse(), target));
}

const matched = (assignment: (number | null)[]) => assignment.filter((r) => r !== null).length;

function assign(ref: Reference, strokes: TimedPoint[][], frame: Frame): (number | null)[] {
  const n = Math.max(ref.strokes.length, strokes.length);
  const cost = Array.from({ length: n }, (_, u) => Array.from({ length: n }, (__, r) => {
    const user = strokes[u], target = ref.strokes[r];
    return !user || !target ? UNMATCHED_COST : fitCost(frame, user, target.median);
  }));
  const rows = hungarian(cost);
  return strokes.map((_, u) => {
    const r = rows[u]!;
    return r < ref.strokes.length && cost[u]![r]! < UNMATCHED_COST ? r : null;
  });
}

interface Candidate { learners: number[]; refs: number[]; gain: number }

/**
 * Takes candidates best first (lowest gain), each only if none of its learner or reference strokes is
 * taken by a better one.
 */
function pick(candidates: Candidate[]): Candidate[] {
  const out: Candidate[] = [];
  for (const c of [...candidates].sort((a, b) => a.gain - b.gain)) {
    if (out.some((o) => o.learners.some((u) => c.learners.includes(u)) || o.refs.some((r) => c.refs.includes(r)))) continue;
    out.push(c);
  }
  return out;
}

/**
 * The rule of continuous strokes, after the one-to-one assignment. Each candidate is measured in a frame
 * fitted without the learner strokes in question (`frameWithout`), since a frame fitted to them makes
 * them fit what they were matched to.
 *
 * Joined: for each missing reference stroke r, a learner stroke matched to r − 1 or r + 1 that fits the two
 * in one (in reference order) at under `joinedGain` times its own cost; or, when r and its neighbour are
 * both missing, an extra learner stroke that fits the two in one that much better than either alone.
 *
 * Split: for each extra learner stroke, the stroke drawn just before or after it, with the two together
 * (in drawing order) fitting the reference stroke the neighbour matched at under `joinedGain` times the
 * neighbour's own cost; or, when the neighbour is extra too, fitting a missing reference stroke that much
 * better than either piece alone.
 */
function continuity(
  ref: Reference, strokes: TimedPoint[][], assignment: (number | null)[], missing: number[], extra: number[],
  frameWithout: (learners: number[]) => Frame,
): { joined: Candidate[]; split: Candidate[] } {
  const median = (r: number) => ref.strokes[r]!.median;
  const joined: Candidate[] = [];
  for (const r of missing) {
    for (const n of [r - 1, r + 1]) {
      if (n < 0 || n >= ref.strokes.length) continue;
      const refs = [Math.min(r, n), Math.max(r, n)];
      const both = refs.flatMap(median);
      const u = assignment.indexOf(n);
      const users = u >= 0 ? [u] : missing.includes(n) ? extra : [];
      for (const v of users) {
        const f = frameWithout([v]);
        const fit = fitCost(f, strokes[v]!, both);
        const alone = u >= 0 ? fitCost(f, strokes[v]!, median(n)) : Math.min(...refs.map((i) => fitCost(f, strokes[v]!, median(i))));
        if (fit < UNMATCHED_COST && fit < READER.joinedGain * alone) joined.push({ learners: [v], refs, gain: fit / alone });
      }
    }
  }
  const split: Candidate[] = [];
  for (const e of extra) {
    for (const n of [e - 1, e + 1]) {
      if (n < 0 || n >= strokes.length) continue;
      const pieces = [Math.min(e, n), Math.max(e, n)];
      const drawn = pieces.flatMap((i) => strokes[i]!);
      const f = frameWithout(pieces);
      const r = assignment[n];
      const targets = r !== null && r !== undefined ? [r] : extra.includes(n) ? missing : [];
      for (const t of targets) {
        const fit = fitCost(f, drawn, median(t));
        const alone = r !== null && r !== undefined
          ? fitCost(f, strokes[n]!, median(t)) : Math.min(...pieces.map((i) => fitCost(f, strokes[i]!, median(t))));
        if (fit < UNMATCHED_COST && fit < READER.joinedGain * alone) split.push({ learners: pieces, refs: [t], gain: fit / alone });
      }
    }
  }
  return { joined: pick(joined), split: pick(split) };
}

export function gradeFree(ref: Reference, written: TimedPoint[][], opts: GradeOptions): FreeResult {
  // Taps are left out before anything else; `kept[u]` is the index, among everything written, of stroke u.
  const kept = written.flatMap((s, i) => (isTap(s) ? [] : [i]));
  const strokes = kept.map((i) => written[i]!);
  let frame = strokes.length ? bboxFrame(ref.strokes.map((s) => s.median), strokes) : IDENTITY;
  let assignment = assign(ref, strokes, frame);
  // Pair each stroke the way round that fits best, so a reversed stroke doesn't skew the frame.
  const oriented = (u: number, r: number): Point[] => {
    const user = strokes[u]!, target = ref.strokes[r]!.median;
    const inRef = mapStroke(frame, user, 'toRef');
    return meanAligned([...inRef].reverse(), target) < meanAligned(inRef, target) ? [...user].reverse() : user;
  };
  const pairs = () => assignment.flatMap((r, u) => (r === null ? [] : [{ ref: ref.strokes[r]!.median, user: oriented(u, r) }]));
  if (pairs().length) {
    const first = { frame, assignment };
    frame = fitAffine(pairs());
    assignment = assign(ref, strokes, frame);
    if (matched(assignment) < matched(first.assignment)) {
      // The affine refit lost strokes the first match had: with few strokes, one far out of place (人's 撇
      // matched to 入's) leaves a single stroke to fit six parameters. Keep the first match, fitted uniformly.
      ({ frame, assignment } = first);
      frame = fitFrame(pairs());
    } else if (pairs().length) frame = fitAffine(pairs());
  }

  // Relationship checks see each stroke the right way round; a reversed stroke is reported by its direction check.
  const userByRef: (Point[] | null)[] = ref.strokes.map(() => null);
  assignment.forEach((r, u) => { if (r !== null) userByRef[r] = oriented(u, r); });

  let missing = ref.strokes.map((_, r) => r).filter((r) => !assignment.includes(r));
  let extra = assignment.flatMap((r, u) => (r === null ? [u] : []));
  const frameWithout = (learners: number[]): Frame => {
    const others = assignment.flatMap((r, u) => (r === null || learners.includes(u) ? [] : [{ ref: ref.strokes[r]!.median, user: oriented(u, r) }]));
    return others.length >= 2 ? fitAffine(others) : bboxFrame(ref.strokes.map((st) => st.median), strokes);
  };
  const { joined, split } = missing.length || extra.length
    ? continuity(ref, strokes, assignment, missing, extra, frameWithout) : { joined: [], split: [] };
  const resolved = [...joined, ...split];
  missing = missing.filter((r) => !resolved.some((c) => c.refs.includes(r)));
  extra = extra.filter((u) => !resolved.some((c) => c.learners.includes(u)));

  // Each continuity finding is one object, shared by every stroke it is about, so it is one issue.
  const findings = new Map<number, CheckResult>();
  for (const j of joined) {
    const u = j.learners[0]!, r = assignment[u];
    const path = r === null || r === undefined ? strokes[u]! : oriented(u, r);
    findings.set(u, joinedFinding(j.refs[0]!, joinPoint(ref, j.refs[0]!, path)));
  }
  for (const p of split) {
    // Pointed at where the pen came up between the pieces.
    const first = strokes[p.learners[0]!]!;
    const finding = splitFinding(first[first.length - 1]!);
    for (const u of p.learners) findings.set(u, finding);
  }

  const grades = strokes.map((s, u) => {
    const r = assignment[u];
    const finding = findings.get(u);
    if (r === null || r === undefined) {
      if (finding) return finish(resolved.find((c) => c.learners.includes(u))!.refs[0]!, [finding]);
      return finish(-1, [{
        check: 'wrongStroke', role: 'reader', severity: 'wrong', score: 0, feedback: feedback('extra', 'wrong', s[0] ?? null),
      }]);
    }
    const grade = gradeWithRelations(ref, r, s, userByRef, frame, true, opts);
    return finding ? withFinding(grade, finding) : grade;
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

  const shape = aspectCheck(ref, strokes.filter((_, u) => !extra.includes(u)));
  const issues: Feedback[] = [
    ...new Set(grades.flatMap((g, u) => (extra.includes(u) ? [] : g.checks.flatMap((c) =>
      c.role === 'reader' && c.severity === 'wrong' && c.feedback ? [c.feedback] : [])))),
    ...(shape?.feedback ? [shape.feedback] : []),
    ...orderIssues,
    ...missing.map((r) => feedback('missing', 'wrong', mapStroke(frame, [ref.strokes[r]!.median[0]!], 'toUser')[0]!, { n: r + 1 })),
    ...extra.map((u) => feedback('extra', 'wrong', strokes[u]![0] ?? null)),
  ];

  // Back to indices among everything written, taps included.
  const all = <T>(perStroke: T[]): (T | null)[] => written.map((_, i) => { const u = kept.indexOf(i); return u < 0 ? null : perStroke[u]!; });
  const at = (u: number) => kept[u]!;
  return {
    assignment: all(assignment), grades: all(grades), missing, orderIssues,
    extra: extra.map(at), ignored: written.flatMap((_, i) => (kept.includes(i) ? [] : [i])),
    split: split.map((p) => ({ ref: p.refs[0]!, strokes: p.learners.map(at) })),
    joined: joined.map((j) => ({ learner: at(j.learners[0]!), refs: j.refs })),
    frame, notes: characterNotes(ref, frame), reader: { reads: issues.length === 0, issues },
  };
}
