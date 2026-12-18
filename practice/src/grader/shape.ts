// Compares a learner's stroke with a reference stroke part by part: a stroke is split at its corners
// (横折 has two parts, 横折钩 three), and each part is judged on its direction, its bend, and its share of
// the stroke. Judging the whole stroke as one curve made a compound stroke fail whenever one part was a
// little long or turned a little, because every point of the curve moved with it.
import { angleOf, dist, frechet, pointAt, polylineLength, resample, toDeg, wrapAngle } from './geometry';
import type { Point } from './types';

/** Simplification tolerance (box units) before looking for corners: smaller wiggles are not corners. */
const SIMPLIFY_EPS = 12;
/** A vertex of the simplified median that turns at least this much is a corner. */
const CORNER_TURN = 45;
/**
 * A part shorter than this (box units) between two corners is the font's rounded or notched corner
 * (the shoulder of 横折): the two corners are one, at its middle.
 */
const SHOULDER_MAX = 80;

/** Ramer–Douglas–Peucker simplification; returns points of `p` itself. */
function simplify(p: Point[], eps: number): Point[] {
  if (p.length < 3) return p;
  const a = p[0]!, b = p[p.length - 1]!, len = dist(a, b) || 1;
  let far = 0, at = 0;
  for (let i = 1; i < p.length - 1; i++) {
    const q = p[i]!;
    const d = Math.abs((b.x - a.x) * (a.y - q.y) - (a.x - q.x) * (b.y - a.y)) / len;
    if (d > far) { far = d; at = i; }
  }
  return far > eps ? [...simplify(p.slice(0, at + 1), eps).slice(0, -1), ...simplify(p.slice(at), eps)] : [a, b];
}

function arcPositions(m: Point[]): number[] {
  const along = [0];
  for (let i = 1; i < m.length; i++) along.push(along[i - 1]! + dist(m[i - 1]!, m[i]!));
  return along;
}

/** Where a reference median turns a corner, as arc-length fractions in (0, 1), in order. */
export function cornersOf(median: Point[]): number[] {
  const along = arcPositions(median);
  const total = along[along.length - 1]!;
  if (total === 0) return [];
  const s = simplify(median, SIMPLIFY_EPS);
  let corners: number[] = [];
  for (let i = 1; i < s.length - 1; i++) {
    const turn = Math.abs(toDeg(wrapAngle(angleOf(s[i]!, s[i + 1]!) - angleOf(s[i - 1]!, s[i]!))));
    if (turn >= CORNER_TURN) corners.push(along[median.indexOf(s[i]!)]! / total);
  }
  for (let i = 0; i + 1 < corners.length;) {
    if ((corners[i + 1]! - corners[i]!) * total < SHOULDER_MAX) {
      corners = [...corners.slice(0, i), (corners[i]! + corners[i + 1]!) / 2, ...corners.slice(i + 2)];
    } else i++;
  }
  return corners;
}

export interface PartComparison {
  /** Degrees between the learner's and the reference's chord of this part. */
  angle: number;
  /** How differently the part bends: Fréchet distance with both chords laid on the unit segment. */
  bend: number;
  /** The part's share of the learner's stroke over its share of the reference stroke. */
  proportion: number;
  /** The reference part's length (box units). */
  refLength: number;
  /** Where the part lies along the learner's stroke (arc-length fractions). */
  from: number; to: number;
}

const USER_POINTS = 33;
const PART_POINTS = 12;

function sub(m: Point[], from: number, to: number): Point[] {
  return Array.from({ length: PART_POINTS }, (_, i) => pointAt(m, from + ((to - from) * i) / (PART_POINTS - 1)));
}

/** The part with its chord laid on the unit segment from (0, 0) to (1, 0). */
function onChord(part: Point[]): Point[] {
  const a = part[0]!, b = part[part.length - 1]!;
  const len = dist(a, b) || 1, th = -angleOf(a, b), c = Math.cos(th), s = Math.sin(th);
  return part.map((p) => {
    const x = (p.x - a.x) / len, y = (p.y - a.y) / len;
    return { x: x * c - y * s, y: x * s + y * c };
  });
}

/** Weights for matching the learner's parts to the reference's: about one unit per noticeable difference. */
const MATCH_ANGLE = 30, MATCH_BEND = 0.2, MATCH_PROPORTION = Math.LN2;

/**
 * Splits the learner's stroke into as many parts as the reference has, where the parts match best, and
 * compares each pair. The split points need not be sharp corners in the learner's stroke: a rounded fold
 * still splits where it turns.
 */
export function compareParts(user: Point[], median: Point[], corners: number[]): PartComparison[] {
  const u = resample(user, USER_POINTS);
  const along = arcPositions(u);
  const userTotal = along[along.length - 1]! || 1;
  const refTotal = polylineLength(median);
  const bounds = [0, ...corners, 1];
  const parts = bounds.length - 1;
  const refParts = Array.from({ length: parts }, (_, i) => sub(median, bounds[i]!, bounds[i + 1]!));

  const compare = (i: number, a: number, b: number): PartComparison => {
    const mine = sub(u, a / (USER_POINTS - 1), b / (USER_POINTS - 1)), theirs = refParts[i]!;
    const share = bounds[i + 1]! - bounds[i]!;
    return {
      angle: Math.abs(toDeg(wrapAngle(angleOf(mine[0]!, mine[PART_POINTS - 1]!) - angleOf(theirs[0]!, theirs[PART_POINTS - 1]!)))),
      bend: frechet(onChord(mine), onChord(theirs)),
      proportion: (along[b]! - along[a]!) / userTotal / share,
      refLength: share * refTotal,
      from: a / (USER_POINTS - 1), to: b / (USER_POINTS - 1),
    };
  };
  if (parts === 1) return [compare(0, 0, USER_POINTS - 1)];

  const cost = (c: PartComparison) => c.angle / MATCH_ANGLE + c.bend / MATCH_BEND +
    Math.abs(Math.log(Math.max(c.proportion, 1e-3))) / MATCH_PROPORTION;
  // best[i][b]: least cost of matching reference parts 0..i-1 to learner points 0..b.
  const best = Array.from({ length: parts + 1 }, () => new Array<number>(USER_POINTS).fill(Infinity));
  const prev = Array.from({ length: parts + 1 }, () => new Array<number>(USER_POINTS).fill(-1));
  best[0]![0] = 0;
  for (let i = 0; i < parts; i++) {
    for (let a = 0; a < USER_POINTS; a++) {
      if (best[i]![a] === Infinity) continue;
      for (let b = a + 1; b < USER_POINTS; b++) {
        if (i === parts - 1 && b !== USER_POINTS - 1) continue;
        const c = best[i]![a]! + cost(compare(i, a, b));
        if (c < best[i + 1]![b]!) { best[i + 1]![b] = c; prev[i + 1]![b] = a; }
      }
    }
  }
  const splits = [USER_POINTS - 1];
  for (let i = parts; i > 0; i--) splits.unshift(prev[i]![splits[0]!]!);
  return Array.from({ length: parts }, (_, i) => compare(i, splits[i]!, splits[i + 1]!));
}
