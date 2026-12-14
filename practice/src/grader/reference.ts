// Turns a graphics.txt entry into a Reference: y-down box units, fake start hooks and end tails
// trimmed, real end hooks detected, and the relationships between strokes derived.
import { angleOf, dist, pointAt, polylineLength, toDeg, wrapAngle } from './geometry';
import { classifyPair, REF_TOUCH_DIST } from './relations';
import type { EndHook, Point, RawCharacter, Reference, Relation } from './types';

const FONT_TOP = 900;

const START_MAX_FRACTION = 0.2;
const START_DEV_DEG = 30;
const START_LOOKAHEAD = 0.3;
const TAIL_MAX_LENGTH = 45;
const TAIL_DEV_DEG = 30;
const HOOK_MIN_TAIL = 50;
const HOOK_MAX_FRACTION = 0.35;
const HOOK_MAX_TAIL = 320;

const absDegBetween = (a: number, b: number) => Math.abs(toDeg(wrapAngle(a - b)));

/** Drops leading points that bend sharply away from where the stroke goes (the font's brush-entry bulge). */
export function trimStartHook(m: Point[]): Point[] {
  const out = [...m];
  while (out.length > 3) {
    const total = polylineLength(out);
    const first = dist(out[0]!, out[1]!);
    const main = angleOf(out[1]!, pointAt(out, START_LOOKAHEAD));
    if (first < START_MAX_FRACTION * total && absDegBetween(angleOf(out[0]!, out[1]!), main) > START_DEV_DEG) {
      out.shift();
    } else break;
  }
  return out;
}

/** Drops tiny final segments that flick away from the stroke (font artifacts, not hooks). */
export function trimEndTail(m: Point[]): Point[] {
  const out = [...m];
  while (out.length > 2) {
    const n = out.length;
    const last = dist(out[n - 2]!, out[n - 1]!);
    const turn = absDegBetween(angleOf(out[n - 2]!, out[n - 1]!), angleOf(out[n - 3]!, out[n - 2]!));
    if (last < TAIL_MAX_LENGTH && turn > TAIL_DEV_DEG) out.pop();
    else break;
  }
  return out;
}

/**
 * A real hook: walking back from the end, the stroke's direction turns at least `minTurnDeg` away from
 * its final direction, and the straight tail after that turn is between `minTail` (default 50) units and
 * min(35% of the stroke, 320 units) long.
 */
export function detectEndHook(m: Point[], minTurnDeg = 60, minTail = HOOK_MIN_TAIL): EndHook | null {
  if (m.length < 3) return null;
  const n = m.length;
  const total = polylineLength(m);
  const final = angleOf(m[n - 2]!, m[n - 1]!);
  let tail = 0;
  for (let k = n - 2; k >= 0; k--) {
    const segAngle = angleOf(m[k]!, m[k + 1]!);
    const turn = toDeg(wrapAngle(final - segAngle));
    if (Math.abs(turn) >= minTurnDeg) {
      if (tail >= minTail && tail <= Math.min(HOOK_MAX_FRACTION * total, HOOK_MAX_TAIL)) {
        return { turnDeg: Math.abs(turn), sign: turn >= 0 ? 1 : -1, tailLength: tail };
      }
      return null;
    }
    tail += dist(m[k]!, m[k + 1]!);
  }
  return null;
}

export function prepareReference(raw: RawCharacter): Reference {
  const flipped = raw.medians.map((median) => median.map(([x, y]) => ({ x, y: FONT_TOP - y })));
  const strokes = flipped.map((median, index) => {
    const trimmed = trimEndTail(trimStartHook(median));
    return { index, median: trimmed, length: polylineLength(trimmed), endHook: detectEndHook(trimmed) };
  });
  // Relations use the untrimmed medians: a trimmed brush entry is still ink, and it is often exactly
  // where one stroke meets another (干's vertical starts on the top horizontal).
  const relations: Relation[] = [];
  for (let i = 0; i < flipped.length; i++) {
    for (let j = i + 1; j < flipped.length; j++) {
      const r = classifyPair(flipped[i]!, flipped[j]!, REF_TOUCH_DIST);
      if (!r) continue;
      relations.push(r.first === 'a'
        ? { a: i, b: j, kind: r.kind, ta: r.ta, tb: r.tb }
        : { a: j, b: i, kind: r.kind, ta: r.tb, tb: r.ta });
    }
  }
  return { character: raw.character, outlines: raw.strokes, strokes, relations };
}
