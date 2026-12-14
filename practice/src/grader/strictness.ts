// One strictness dial (0 = lenient, 1 = strict) mapped to every grading threshold.

export interface Thresholds {
  /** Start/end distance from the reference, in reference units. */
  posClose: number; posWrong: number;
  /** Allowed ratio of learner length to reference length, as [lo, hi]. */
  lenClose: [number, number]; lenWrong: [number, number];
  /** Normalized Fréchet distance between stroke shapes. */
  shapeClose: number; shapeWrong: number;
  /** How far (fraction of the stroke's length) a crossing may move along either stroke. */
  crossClose: number; crossWrong: number;
  /** Minimum turn, in degrees, for a learner's stroke to count as hooked. */
  hookTurnMin: number;
  /** Misses on one stroke before the hint shows by itself. */
  autoHintAfter: number;
  /** Position thresholds are multiplied by this while the learner's frame is not yet trusted. */
  untrustedPosFactor: number;
}

export const LENIENT: Thresholds = {
  posClose: 90, posWrong: 200, lenClose: [0.65, 1.5], lenWrong: [0.4, 2.5],
  shapeClose: 0.35, shapeWrong: 0.6, crossClose: 0.1, crossWrong: 0.2, hookTurnMin: 30, autoHintAfter: 3, untrustedPosFactor: 2.5,
};

export const STRICT: Thresholds = {
  posClose: 40, posWrong: 100, lenClose: [0.85, 1.18], lenWrong: [0.6, 1.6],
  shapeClose: 0.2, shapeWrong: 0.4, crossClose: 0.05, crossWrong: 0.1, hookTurnMin: 50, autoHintAfter: 2, untrustedPosFactor: 2.0,
};

export const DEFAULT_STRICTNESS = 0.5;

const lerp = (a: number, b: number, s: number) => a + (b - a) * s;

export function thresholds(s = DEFAULT_STRICTNESS): Thresholds {
  const t = Math.min(Math.max(s, 0), 1);
  const L = LENIENT, S = STRICT;
  return {
    posClose: lerp(L.posClose, S.posClose, t),
    posWrong: lerp(L.posWrong, S.posWrong, t),
    lenClose: [lerp(L.lenClose[0], S.lenClose[0], t), lerp(L.lenClose[1], S.lenClose[1], t)],
    lenWrong: [lerp(L.lenWrong[0], S.lenWrong[0], t), lerp(L.lenWrong[1], S.lenWrong[1], t)],
    shapeClose: lerp(L.shapeClose, S.shapeClose, t),
    shapeWrong: lerp(L.shapeWrong, S.shapeWrong, t),
    crossClose: lerp(L.crossClose, S.crossClose, t),
    crossWrong: lerp(L.crossWrong, S.crossWrong, t),
    hookTurnMin: lerp(L.hookTurnMin, S.hookTurnMin, t),
    // Halves round down, so the default (0.5) gives the spec's two misses.
    autoHintAfter: Math.ceil(lerp(L.autoHintAfter, S.autoHintAfter, t) - 0.5),
    untrustedPosFactor: lerp(L.untrustedPosFactor, S.untrustedPosFactor, t),
  };
}
