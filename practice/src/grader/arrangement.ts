// The reader's arrangement and length-order checks. Both compare the learner's stroke with the strokes
// they have already drawn, never with where the font puts it: a learner who starts low writes everything
// low, and that is no error.
import { feedback, result } from './checks';
import { dedupe, polylineLength, resample, toDeg } from './geometry';
import type { MessageArgs } from './messages';
import { READER } from './reader';
import type { CheckResult, Point, Reference } from './types';

/** Length order: both strokes' chords lie within this many degrees of horizontal, or both of vertical... */
const LENGTH_ORDER_AXIS_TOL = 20;
/** ...they are at least this far apart across their direction (reference units)... */
const LENGTH_ORDER_MIN_APART = 40;
/** ...and the shorter one lies at least this much alongside the other, along their direction. */
const LENGTH_ORDER_MIN_OVERLAP = 0.5;
/** Strokes are resampled to this many points, so a centroid weighs the stroke evenly along its length. */
const CENTROID_POINTS = 32;

type Axis = 'x' | 'y';

interface Extent { centroid: number; min: number; max: number }

function extentOn(pts: Point[], axis: Axis): Extent {
  const even = resample(pts, CENTROID_POINTS);
  const vs = even.map((p) => p[axis]);
  return { centroid: vs.reduce((s, v) => s + v, 0) / vs.length, min: Math.min(...vs), max: Math.max(...vs) };
}

/** How much of the shorter extent the two extents share, as a fraction of it (a point counts whole when inside the other). */
function overlapFraction(a: Extent, b: Extent): number {
  const shorter = Math.min(a.max - a.min, b.max - b.min);
  if (shorter <= 0) return a.min <= b.max && b.min <= a.max ? 1 : 0;
  return Math.max(0, Math.min(a.max, b.max) - Math.max(a.min, b.min)) / shorter;
}

/** Which way a stroke's chord runs: 'x' within the tolerance of horizontal, 'y' of vertical, else null. */
function chordAxis(pts: Point[]): Axis | null {
  const a = pts[0]!, b = pts[pts.length - 1]!;
  const deg = toDeg(Math.atan2(Math.abs(b.y - a.y), Math.abs(b.x - a.x)));
  if (deg <= LENGTH_ORDER_AXIS_TOL) return 'x';
  if (deg >= 90 - LENGTH_ORDER_AXIS_TOL) return 'y';
  return null;
}

const SIDE: Record<Axis, [NonNullable<MessageArgs['side']>, NonNullable<MessageArgs['side']>]> = {
  x: ['left of', 'right of'], y: ['above', 'below'],
};

/**
 * Arrangement and length order of reference stroke `k` against each stroke drawn before it. `userByRef[i]`
 * is the learner's stroke for reference stroke i (learner coordinates), or null; `scale` is the learner's
 * size relative to the reference. Every result is the reader's and belongs to stroke k, the later of the
 * pair: the earlier stroke was fine when it was drawn.
 */
export function checkArrangement(ref: Reference, k: number, userByRef: (Point[] | null)[], scale: number): CheckResult[] {
  const raw = userByRef[k];
  if (!raw || raw.length < 2) return [];
  const mine = dedupe(raw);
  const rk = ref.strokes[k]!;
  const out: CheckResult[] = [];
  const anchor = resample(mine, 3)[1]!;
  userByRef.forEach((otherRaw, j) => {
    if (j >= k || !otherRaw || otherRaw.length < 2) return;
    const other = dedupe(otherRaw);
    const rj = ref.strokes[j]!;
    const detail = { stroke: j + 1 };

    for (const axis of ['x', 'y'] as const) {
      const ek = extentOn(rk.median, axis), ej = extentOn(rj.median, axis);
      const refDiff = ek.centroid - ej.centroid;
      if (Math.abs(refDiff) < READER.arrangeMinSep || overlapFraction(ek, ej) > READER.arrangeMaxOverlap) continue;
      const userDiff = extentOn(mine, axis).centroid - extentOn(other, axis).centroid;
      const wrong = Math.sign(userDiff) === -Math.sign(refDiff) && Math.abs(userDiff) > READER.arrangeSlack * scale;
      const side = SIDE[axis][refDiff > 0 ? 1 : 0];
      out.push(result('arrangement', 'reader', wrong ? 'wrong' : 'ok', wrong ? 0 : 1,
        feedback('arrangement', 'wrong', anchor, { side, n: j + 1 }),
        { ...detail, axis: axis === 'x' ? 0 : 1, refDiff, userDiff: userDiff / scale }));
    }

    const axis = chordAxis(rk.median);
    if (!axis || chordAxis(rj.median) !== axis) return;
    const across: Axis = axis === 'x' ? 'y' : 'x';
    const apart = Math.abs(extentOn(rk.median, across).centroid - extentOn(rj.median, across).centroid);
    if (apart < LENGTH_ORDER_MIN_APART) return;
    if (overlapFraction(extentOn(rk.median, axis), extentOn(rj.median, axis)) < LENGTH_ORDER_MIN_OVERLAP) return;
    const kLonger = rk.length >= rj.length;
    const refRatio = kLonger ? rk.length / rj.length : rj.length / rk.length;
    if (refRatio < READER.lengthOrderMinRatio) return;
    const lk = polylineLength(mine), lj = polylineLength(other);
    const userRatio = kLonger ? lk / Math.max(lj, 1e-6) : lj / Math.max(lk, 1e-6);
    const wrong = userRatio < READER.lengthOrderLearnerMin;
    out.push(result('lengthOrder', 'reader', wrong ? 'wrong' : 'ok', wrong ? 0 : 1,
      feedback('lengthOrder', 'wrong', anchor, { rel: kLonger ? 'longer' : 'shorter', n: j + 1 }),
      { ...detail, refRatio, userRatio }));
  });
  return out;
}
