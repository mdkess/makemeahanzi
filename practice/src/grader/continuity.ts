// The rule of continuous strokes: each stroke is written in one movement. A stroke written in pieces, or
// two strokes run together, fails the reader with its own message. A tap is no stroke at all: it is ignored.
import { feedback, finish, result } from './checks';
import { dist, meanAligned, pointAt, polylineLength } from './geometry';
import { kindCheck, READER } from './reader';
import type { CheckResult, Point, Reference, RefStroke, StrokeGrade } from './types';

/** A touch of the pen too short to be a stroke. */
export const isTap = (stroke: Point[]): boolean => polylineLength(stroke) < READER.tapLength;

/** A piece of a stroke is a split only when the rest of the stroke is still to come: at most this much was drawn. */
export const SPLIT_MAX_PREFIX = 0.75;

/** The reference median up to the arc-length fraction `t`. */
function medianPrefix(m: Point[], t: number): Point[] {
  const total = polylineLength(m);
  const out: Point[] = [m[0]!];
  let acc = 0;
  for (let i = 1; i < m.length; i++) {
    acc += dist(m[i - 1]!, m[i]!);
    if (acc >= t * total) break;
    out.push(m[i]!);
  }
  return [...out, pointAt(m, t)];
}

/**
 * Is the learner's stroke (`uInRef`, reference units) only the first piece of `r`, written as a stroke of
 * its own? Only a stroke of the wrong kind is asked: it must fit the reference up to one of its corners,
 * and that piece must leave at least a quarter of the stroke unwritten. Returns a failing reader check,
 * with no anchor (the caller places it), or null.
 */
export function splitCheck(r: RefStroke, uInRef: Point[]): CheckResult | null {
  if (uInRef.length < 2 || r.corners.length === 0) return null;
  if (kindCheck(r, uInRef).severity !== 'wrong') return null;
  for (const c of r.corners) {
    if (c > SPLIT_MAX_PREFIX) break;
    const fit = meanAligned(uInRef, medianPrefix(r.median, c));
    if (fit < READER.splitPrefixFit) return splitFinding(null, { corner: c, fit });
  }
  return null;
}

/**
 * Did the learner run strokes k and k + 1 together (`uInRef` in reference units)? Yes when the two strokes
 * in one fit it much better than stroke k alone, and it is clearly longer than stroke k. They must also fit
 * it better than stroke k + 1 alone: that is a later stroke drawn in place of k, which looks like the two
 * in one when stroke k is short. Returns a failing reader check, with no anchor (the caller places it), or null.
 */
export function joinedCheck(ref: Reference, k: number, uInRef: Point[]): CheckResult | null {
  const a = ref.strokes[k], b = ref.strokes[k + 1];
  if (!a || !b || uInRef.length < 2) return null;
  const alone = meanAligned(uInRef, a.median), next = meanAligned(uInRef, b.median);
  const both = meanAligned(uInRef, [...a.median, ...b.median]);
  const length = polylineLength(uInRef);
  if (both >= READER.joinedGain * alone || both >= next || length <= READER.joinedLength * a.length) return null;
  return joinedFinding(k, null, { alone, next, both, length: length / a.length });
}

/** The reader's finding that a stroke was written in pieces, pointed at `anchor` (learner units). */
export const splitFinding = (anchor: Point | null, detail?: Record<string, number>): CheckResult =>
  result('split', 'reader', 'wrong', 0, feedback('splitStroke', 'wrong', anchor), detail);

/** The reader's finding that strokes k and k + 1 were written as one, pointed at `anchor` (learner units). */
export const joinedFinding = (k: number, anchor: Point | null, detail?: Record<string, number>): CheckResult =>
  result('joined', 'reader', 'wrong', 0, feedback('joinedStrokes', 'wrong', anchor, { n: k + 1 }), detail);

/** Where, along a learner stroke that runs strokes k and k + 1 together, stroke k should have ended. */
export function joinPoint(ref: Reference, k: number, stroke: Point[]): Point {
  const a = ref.strokes[k]!, b = ref.strokes[k + 1]!;
  return pointAt(stroke, a.length / (a.length + dist(a.median[a.median.length - 1]!, b.median[0]!) + b.length));
}

/**
 * The grade with a continuity finding added. A stroke written in pieces or run into the next is the wrong
 * kind of stroke because of it: the finding replaces the kind failure, which it explains.
 */
export function withFinding(grade: StrokeGrade, finding: CheckResult): StrokeGrade {
  return finish(grade.refIndex, [...grade.checks.filter((c) => !(c.check === 'kind' && c.severity === 'wrong')), finding]);
}
