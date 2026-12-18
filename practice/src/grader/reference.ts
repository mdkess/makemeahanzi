// Turns a graphics.txt entry into a Reference: y-down box units, fake start hooks and end tails
// trimmed, real end hooks detected, and the relationships between strokes derived.
import { CONFUSABLE_RULES } from './confusables';
import { angleOf, dist, pointAt, polylineLength, toDeg, wrapAngle } from './geometry';
import { inkGap, outlinePolygon } from './outline';
import { classifyPair, REF_TOUCH_DIST } from './relations';
import { cornersOf } from './shape';
import type { EndHook, Point, RawCharacter, Reference, RefStroke, Relation } from './types';

const FONT_TOP = 900;

const START_MAX_LENGTH = 80;
const START_MAX_FRACTION = 0.3;
const START_BODY_WINDOW = 80;
const START_DEV_DEG = 30;
/** A trimmed start keeps at least this much stroke (box units, or fraction of it) before its first crossing. */
const CROSS_KEEP_MIN = 32;
const CROSS_KEEP_FRACTION = 0.08;
const TAIL_MAX_LENGTH = 45;
const TAIL_DEV_DEG = 30;
const HOOK_MIN_TAIL = 50;
const HOOK_MAX_FRACTION = 0.35;
const HOOK_MAX_TAIL = 320;
/** Outlines at most this far apart (box units) are drawn joined; anything wider shows white between them. */
const INK_JOIN_GAP = 3;

const absDegBetween = (a: number, b: number) => Math.abs(toDeg(wrapAngle(a - b)));

/**
 * Drops the font's brush-entry bulge: the longest leading run, at most min(80 units, 30% of the stroke),
 * whose direction is more than 30° off the next 80 units of the stroke. Comparing with the stretch right
 * after the cut (not with a fixed fraction of the stroke) catches entries that curl in over several short
 * segments, and the length cap keeps the first leg of a folded stroke (夕, 月's 横折钩) however sharp the fold.
 * `maxCut` (box units) bounds the trim further, so a start that pokes through another stroke keeps that crossing.
 */
export function trimStartHook(m: Point[], maxCut = Infinity): Point[] {
  if (m.length < 3) return [...m];
  const along = [0];
  for (let i = 1; i < m.length; i++) along.push(along[i - 1]! + dist(m[i - 1]!, m[i]!));
  const total = along[along.length - 1]!;
  const cap = Math.min(START_MAX_LENGTH, START_MAX_FRACTION * total, maxCut);
  const span = Math.min(START_BODY_WINDOW, START_MAX_FRACTION * total);
  let cut = 0;
  for (let k = 1; k < m.length - 1 && along[k]! <= cap; k++) {
    const entry = angleOf(m[0]!, m[k]!);
    const body = angleOf(m[k]!, pointAt(m, Math.min(1, (along[k]! + span) / total)));
    if (absDegBetween(entry, body) > START_DEV_DEG) cut = k;
  }
  return m.slice(cut);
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

/** cnchar-order letters for strokes that end in a hook or a flick: 竖钩 横斜钩 横折钩 横折提 弯钩 竖弯钩
 * 横折折折钩 竖折折钩 斜钩/卧钩, and 竖提. Every other letter is a stroke with no hook, except `e`, which
 * cnchar uses for both 横撇 (no hook) and 横钩. */
const HOOKED_TYPES = 'ghoprtuwyz';
const HOOK_OR_NOT_TYPE = 'e';

/**
 * Whether a stroke ends in a hook comes from its stroke type when that is known: a fold whose font corner
 * is rounded (尺's 横折) can look like a hook, and a real flick can be too small in the font to measure.
 * Without a stroke type, the shape decides.
 */
function endHookFor(median: Point[], type: string | undefined): Pick<RefStroke, 'endHook' | 'hookOptional'> {
  const found = detectEndHook(median);
  if (type === undefined) return { endHook: found, hookOptional: false };
  if (type === HOOK_OR_NOT_TYPE) return { endHook: null, hookOptional: true };
  if (!HOOKED_TYPES.includes(type)) return { endHook: null, hookOptional: false };
  return { endHook: found, hookOptional: found === null };
}

export function prepareReference(raw: RawCharacter): Reference {
  const flipped = raw.medians.map((median) => median.map(([x, y]) => ({ x, y: FONT_TOP - y })));
  // Relations use the untrimmed medians: a trimmed brush entry is still ink, and it is often exactly
  // where one stroke meets another (干's vertical starts on the top horizontal). A touch or tee also needs
  // the font's ink to join: centre lines that pass close (仿's 撇 by 亻) can still leave white between them.
  const polygons = raw.strokes.map(outlinePolygon);
  const joined = (i: number, j: number) => !polygons[i]?.length || !polygons[j]?.length ||
    inkGap(polygons[i]!, polygons[j]!) <= INK_JOIN_GAP;
  const relations: Relation[] = [];
  for (let i = 0; i < flipped.length; i++) {
    for (let j = i + 1; j < flipped.length; j++) {
      const r = classifyPair(flipped[i]!, flipped[j]!, REF_TOUCH_DIST);
      if (!r || (r.kind !== 'cross' && !joined(i, j))) continue;
      relations.push(r.first === 'a'
        ? { a: i, b: j, kind: r.kind, ta: r.ta, tb: r.tb }
        : { a: j, b: i, kind: r.kind, ta: r.tb, tb: r.ta });
    }
  }
  const strokes = flipped.map((median, index) => {
    // Keep enough of the start that every crossing the stroke makes still reads as a crossing: more than
    // the crossing check's end tolerance, max(26 units, 8% of the stroke), for the learner's ink.
    const length = polylineLength(median);
    const keep = Math.max(CROSS_KEEP_MIN, CROSS_KEEP_FRACTION * length);
    const maxCut = relations.filter((r) => r.kind === 'cross' && (r.a === index || r.b === index))
      .reduce((m, r) => Math.min(m, (r.a === index ? r.ta : r.tb) * length - keep), Infinity);
    const trimmed = trimEndTail(trimStartHook(median, Math.max(0, maxCut)));
    const type = raw.strokeTypes?.[index];
    return {
      index, median: trimmed, length: polylineLength(trimmed), ...endHookFor(trimmed, type),
      corners: cornersOf(trimmed), ...(type !== undefined ? { type } : {}),
    };
  });
  const rules = CONFUSABLE_RULES[raw.character];
  return { character: raw.character, outlines: raw.strokes, strokes, relations, ...(rules ? { rules } : {}) };
}
