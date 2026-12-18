// Classifies how two strokes meet: crossing, one ending on the other (tee), or touching end to end.
import { closestApproach, polylineLength } from './geometry';
import type { Point, RelationKind } from './types';

/** Half the stroke width assumed for reference strokes, in box units. */
export const REF_HALF_WIDTH = 30;
/** Reference strokes closer than this (two half-widths plus slack) are considered to touch. */
export const REF_TOUCH_DIST = 68;

const INTERSECT_EPS = 4;

export interface PairRelation { kind: RelationKind; first: 'a' | 'b'; ta: number; tb: number }

/**
 * How stroke `a` and stroke `b` meet, or null if they don't come within `touchDist`.
 * For a tee, `first` names the stroke whose end lies on the other. A meeting point within `endDist / 2`
 * of a stroke's end, or within `minEndFrac` of its length, is at that end (so it is a tee or touch, not a
 * crossing); `endDist` defaults to `touchDist`.
 */
export function classifyPair(
  a: Point[], b: Point[], touchDist: number, endDist = touchDist, minEndFrac = 0.08,
): PairRelation | null {
  const c = closestApproach(a, b);
  if (c.dist > touchDist) return null;
  const endsAt = (t: number, length: number) => {
    const tol = Math.max(minEndFrac, length === 0 ? 1 : endDist / 2 / length);
    return t <= tol || t >= 1 - tol;
  };
  const aEnds = endsAt(c.ta, polylineLength(a));
  const bEnds = endsAt(c.tb, polylineLength(b));
  let kind: RelationKind;
  let first: 'a' | 'b' = 'a';
  if (aEnds && bEnds) kind = 'touch';
  else if (aEnds) kind = 'tee';
  else if (bEnds) { kind = 'tee'; first = 'b'; }
  else kind = c.dist > INTERSECT_EPS ? 'touch' : 'cross';
  return { kind, first, ta: c.ta, tb: c.tb };
}
