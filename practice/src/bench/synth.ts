// Synthetic handwriting generated from reference medians, for testing the grader without a human.
import { angleOf, closestApproach, dist, pointAt, polylineLength, polylineLength as len, resample } from '../grader/geometry';
import { SPLIT_MAX_PREFIX } from '../grader/continuity';
import { classifyPair, REF_TOUCH_DIST } from '../grader/relations';
import type { Point, Reference, TimedPoint } from '../grader/types';

export interface WriteOptions { wobble?: number; overshoot?: number; points?: number; msPerPoint?: number }

const DENSE = 240;

/**
 * A plausible hand-drawn version of `median`: smooth sideways wobble (up to `wobble` units), each end
 * over- or undershot by up to `overshoot` units along the stroke, resampled to `points` timed points.
 */
export function writeStroke(median: Point[], rand: () => number, opts: WriteOptions = {}): TimedPoint[] {
  const { wobble = 10, overshoot = 12, points = 40, msPerPoint = 8 } = opts;
  const total = polylineLength(median);
  if (median.length < 2 || total === 0) {
    return Array.from({ length: points }, (_, i) => ({ ...median[0]!, t: i * msPerPoint }));
  }
  const startShift = (rand() * 2 - 1) * overshoot;
  const endShift = (rand() * 2 - 1) * overshoot;
  // Trim or extend each end along its tangent.
  const t0 = Math.max(0, -startShift) / total;
  const t1 = 1 - Math.max(0, -endShift) / total;
  let path = resample(
    [pointAt(median, t0), ...median.filter((_, k) => {
      const at = polylineLength(median.slice(0, k + 1)) / total;
      return at > t0 && at < t1;
    }), pointAt(median, t1)],
    DENSE,
  );
  if (startShift > 0) {
    const a = angleOf(path[1]!, path[0]!);
    path = [{ x: path[0]!.x + startShift * Math.cos(a), y: path[0]!.y + startShift * Math.sin(a) }, ...path];
  }
  if (endShift > 0) {
    const n = path.length;
    const a = angleOf(path[n - 2]!, path[n - 1]!);
    path = [...path, { x: path[n - 1]!.x + endShift * Math.cos(a), y: path[n - 1]!.y + endShift * Math.sin(a) }];
  }
  path = resample(path, DENSE);
  // Low-frequency sideways wobble: two sines with random amplitude, frequency and phase.
  const waves = [0, 1].map(() => ({
    amp: wobble * (0.3 + 0.7 * rand()) / 2, freq: 0.5 + 2 * rand(), phase: rand() * 2 * Math.PI,
  }));
  const wobbled = path.map((p, i) => {
    const prev = path[Math.max(0, i - 1)]!, next = path[Math.min(path.length - 1, i + 1)]!;
    const a = angleOf(prev, next) + Math.PI / 2;
    const s = i / (path.length - 1);
    const off = waves.reduce((sum, w) => sum + w.amp * Math.sin(2 * Math.PI * w.freq * s + w.phase), 0);
    return { x: p.x + off * Math.cos(a), y: p.y + off * Math.sin(a) };
  });
  // Uneven point spacing and speed: hands slow down near the ends of a stroke, and timing jitters.
  const ease = 0.8 * rand();
  const cum = [0];
  for (let i = 1; i < wobbled.length; i++) cum.push(cum[i - 1]! + Math.hypot(wobbled[i]!.x - wobbled[i - 1]!.x, wobbled[i]!.y - wobbled[i - 1]!.y));
  const total2 = cum[cum.length - 1]!;
  let t = 0;
  return Array.from({ length: points }, (_, i) => {
    const u = points === 1 ? 0 : i / (points - 1);
    const p = pointAt(wobbled, (1 - ease) * u + ease * (1 - Math.cos(Math.PI * u)) / 2);
    if (i > 0) t += msPerPoint * (0.6 + 0.8 * rand());
    return { x: p.x, y: p.y, t: Math.round(t) };
  }).filter(() => total2 >= 0);
}

// ---------------------------------------------------------------------------------------------------
// Whole characters and deliberate mistakes. Strokes are built in reference space, mistakes are applied
// there, and then the whole character is placed (scaled, offset, rotated) like a learner would write it.


export interface PlaceOptions { scale?: [number, number]; offset?: number; rotateDeg?: number; proportion?: number }

/** `expect` is the message that counts as catching the mistake; `alsoAccept` lists others that describe it too. */
export interface Mistake { strokes: TimedPoint[][]; target: number; expect: string; alsoAccept?: string[] }

const BOX_CENTER = { x: 512, y: 512 };

/** Each stroke written by hand in reference space, with its length varied by up to ±proportion. */
function writeInRefSpace(ref: Reference, rand: () => number, proportion: number): TimedPoint[][] {
  return ref.strokes.map((s) => {
    const k = 1 + (rand() * 2 - 1) * proportion;
    const c = s.median.reduce((acc, p) => ({ x: acc.x + p.x / s.median.length, y: acc.y + p.y / s.median.length }), { x: 0, y: 0 });
    return writeStroke(s.median.map((p) => ({ x: c.x + (p.x - c.x) * k, y: c.y + (p.y - c.y) * k })), rand);
  });
}

/** Places a reference-space character the way a learner might: scaled, offset and slightly rotated. */
function place(strokes: TimedPoint[][], rand: () => number, opts: PlaceOptions = {}): TimedPoint[][] {
  const { scale = [0.6, 1.0], offset = 80, rotateDeg = 5 } = opts;
  const s = scale[0] + rand() * (scale[1] - scale[0]);
  const ox = (rand() * 2 - 1) * offset, oy = (rand() * 2 - 1) * offset;
  const a = ((rand() * 2 - 1) * rotateDeg * Math.PI) / 180;
  const cos = Math.cos(a), sin = Math.sin(a);
  return strokes.map((st) => st.map((p) => {
    const x = p.x - BOX_CENTER.x, y = p.y - BOX_CENTER.y;
    return { x: BOX_CENTER.x + s * (cos * x - sin * y) + ox, y: BOX_CENTER.y + s * (sin * x + cos * y) + oy, t: p.t };
  }));
}

export function writeCharacter(ref: Reference, rand: () => number, opts: PlaceOptions = {}): TimedPoint[][] {
  return place(writeInRefSpace(ref, rand, opts.proportion ?? 0.1), rand, opts);
}

const translate = (st: TimedPoint[], dx: number, dy: number) => st.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy }));
const pickIndex = (rand: () => number, from: number, to: number) => from + Math.floor(rand() * (to - from));

/** First fraction `f` of a stroke, by length. */
function prefix(st: TimedPoint[], f: number): TimedPoint[] {
  const total = len(st);
  const out: TimedPoint[] = [];
  let acc = 0;
  for (let i = 0; i < st.length; i++) {
    if (i > 0) acc += dist(st[i - 1]!, st[i]!);
    if (acc > f * total) break;
    out.push(st[i]!);
  }
  return out.length >= 2 ? out : st.slice(0, 2);
}

/** Strokes after the frame is trusted (index ≥ 2) are the fair targets for position and length mistakes. */
const FIRST_FAIR = 2;

export function reverseStroke(ref: Reference, i: number, rand: () => number): Mistake | null {
  if (i >= ref.strokes.length) return null;
  const s = writeInRefSpace(ref, rand, 0.1);
  s[i] = [...s[i]!].reverse().map((p, k) => ({ ...p, t: k * 8 }));
  return { strokes: place(s, rand), target: i, expect: 'direction' };
}

export function dropHook(ref: Reference, rand: () => number): Mistake | null {
  const i = ref.strokes.findIndex((s) => s.endHook);
  if (i < 0) return null;
  const s = writeInRefSpace(ref, rand, 0.1);
  const r = ref.strokes[i]!;
  s[i] = writeStroke(prefix(r.median.map((p) => ({ ...p, t: 0 })), 1 - r.endHook!.tailLength / r.length), rand);
  return { strokes: place(s, rand), target: i, expect: 'missedHook' };
}

/**
 * For the instructor's mistakes: `styleOnly` keeps to mistakes the reader has no reason to stop, so they
 * measure the instructor alone. Without it, a shifted stroke may land across another stroke, and a
 * shortened one may lose its hook or a leg: the reader rightly stops those.
 */
export interface StyleOptions { styleOnly?: boolean }

/** How far (box units) a moved stroke must stay from a stroke it doesn't cross in the reference. */
const STYLE_CLEARANCE = 40;
/** A crossing kept by a moved stroke must lie at least this far (fraction of each stroke) from its ends. */
const STYLE_CROSS_MARGIN = 0.15;

/** Moving stroke i by (dx, dy) leaves its crossings with the strokes before it as they were, clearly. */
function keepsCrossings(ref: Reference, i: number, dx: number, dy: number): boolean {
  const moved = ref.strokes[i]!.median.map((p) => ({ x: p.x + dx, y: p.y + dy }));
  return ref.strokes.slice(0, i).every((other, j) => {
    const crosses = ref.relations.some((r) => r.kind === 'cross' && ((r.a === i && r.b === j) || (r.a === j && r.b === i)));
    if (!crosses) return closestApproach(moved, other.median).dist > STYLE_CLEARANCE;
    const c = classifyPair(moved, other.median, REF_TOUCH_DIST);
    const inner = (t: number) => t >= STYLE_CROSS_MARGIN && t <= 1 - STYLE_CROSS_MARGIN;
    return c?.kind === 'cross' && inner(c.ta) && inner(c.tb);
  });
}

export function shiftStart(ref: Reference, rand: () => number, opts: StyleOptions = {}): Mistake | null {
  if (ref.strokes.length <= FIRST_FAIR) return null;
  const i = pickIndex(rand, FIRST_FAIR, ref.strokes.length);
  const s = writeInRefSpace(ref, rand, 0.1);
  const drawn = rand() * 2 * Math.PI;
  // With styleOnly, the first of eight directions (from the one drawn) that keeps the crossings as they were.
  const a = opts.styleOnly
    ? Array.from({ length: 8 }, (_, k) => drawn + (k * Math.PI) / 4).find((t) => keepsCrossings(ref, i, 180 * Math.cos(t), 180 * Math.sin(t)))
    : drawn;
  if (a === undefined) return null;
  s[i] = translate(s[i]!, 180 * Math.cos(a), 180 * Math.sin(a));
  return { strokes: place(s, rand), target: i, expect: 'start' };
}

export function shorten(ref: Reference, rand: () => number, opts: StyleOptions = {}): Mistake | null {
  // With styleOnly: a stroke with no corner and no hook, whose crossings all lie well inside the part kept.
  const plain = (st: Reference['strokes'][number]) => st.corners.length === 0 && !st.endHook && !st.hookOptional &&
    ref.relations.every((r) => r.kind !== 'cross' || (r.a === st.index ? r.ta : r.b === st.index ? r.tb : 0) <= 0.3);
  const candidates = ref.strokes.filter((st) => st.index >= FIRST_FAIR && st.length >= 150 && (!opts.styleOnly || plain(st)))
    .map((st) => st.index);
  if (!candidates.length) return null;
  const i = candidates[pickIndex(rand, 0, candidates.length)]!;
  const s = writeInRefSpace(ref, rand, 0.1);
  s[i] = prefix(s[i]!, 0.45);
  return { strokes: place(s, rand), target: i, expect: 'tooShort' };
}

export function swapOrder(ref: Reference, rand: () => number): Mistake | null {
  if (ref.strokes.length < 2) return null;
  const i = pickIndex(rand, 0, ref.strokes.length - 1);
  const s = place(writeInRefSpace(ref, rand, 0.1), rand);
  [s[i], s[i + 1]] = [s[i + 1]!, s[i]!];
  return { strokes: s, target: i, expect: 'order' };
}

export function omitStroke(ref: Reference, rand: () => number): Mistake | null {
  if (ref.strokes.length < 2) return null;
  const i = pickIndex(rand, 0, ref.strokes.length);
  const s = place(writeInRefSpace(ref, rand, 0.1), rand);
  s.splice(i, 1);
  return { strokes: s, target: i, expect: 'missing' };
}

export function extraStroke(ref: Reference, rand: () => number): Mistake | null {
  const s = writeInRefSpace(ref, rand, 0.1);
  const at = { x: 100 + rand() * 824, y: 100 + rand() * 824 };
  const a = rand() * 2 * Math.PI;
  const stray = writeStroke([at, { x: at.x + 120 * Math.cos(a), y: at.y + 120 * Math.sin(a) }], rand);
  return { strokes: place([...s, stray], rand), target: s.length, expect: 'extra' };
}

/** Slides the later stroke of the first crossing so that its nearer end sits on the other stroke (扌 → 干). */
export function crossToTee(ref: Reference, rand: () => number): Mistake | null {
  const rel = ref.relations.find((r) => r.kind === 'cross');
  if (!rel) return null;
  const k = Math.max(rel.a, rel.b), other = Math.min(rel.a, rel.b);
  const km = ref.strokes[k]!.median, om = ref.strokes[other]!.median;
  const c = closestApproach(km, om);
  const onK = pointAtFraction(km, c.ta);
  const end = c.ta < 0.5 ? km[0]! : km[km.length - 1]!;
  const s = writeInRefSpace(ref, rand, 0.1);
  s[k] = writeStroke(km.map((p) => ({ x: p.x + onK.x - end.x, y: p.y + onK.y - end.y })), rand);
  return { strokes: place(s, rand), target: k, expect: 'shouldStickOut' };
}

/** Pulls the later stroke of the first touch further from the other, leaving a clear gap. */
export function touchToGap(ref: Reference, rand: () => number, inkHalfWidth = 20): Mistake | null {
  const crosses = (i: number) => ref.relations.some((r) => r.kind === 'cross' && (r.a === i || r.b === i));
  const rel = ref.relations.find((r) => r.kind !== 'cross' && !crosses(Math.max(r.a, r.b)));
  if (!rel) return null;
  const k = Math.max(rel.a, rel.b), other = Math.min(rel.a, rel.b);
  const km = ref.strokes[k]!.median, om = ref.strokes[other]!.median;
  const c = closestApproach(km, om);
  const pk = pointAtFraction(km, c.ta), po = pointAtFraction(om, c.tb);
  let dx = pk.x - po.x, dy = pk.y - po.y;
  let d = Math.hypot(dx, dy);
  if (d < 1) { // Touching exactly: move perpendicular to the other stroke.
    const a = Math.atan2(om[om.length - 1]!.y - om[0]!.y, om[om.length - 1]!.x - om[0]!.x) + Math.PI / 2;
    dx = Math.cos(a); dy = Math.sin(a); d = 1;
  }
  // A clear gap: 4 ink half-widths wider than the font's own (which may already be wide: fat strokes, trimmed entries).
  const move = 4 * inkHalfWidth;
  const s = writeInRefSpace(ref, rand, 0.1);
  s[k] = writeStroke(km.map((p) => ({ x: p.x + (dx / d) * move, y: p.y + (dy / d) * move })), rand, { wobble: 4, overshoot: 0 });
  return { strokes: place(s, rand), target: k, expect: 'shouldTouch' };
}

const pointAtFraction = (m: Point[], t: number): Point => pointAt(m, t);

/** Draws a later stroke where stroke k belongs (strokes before k are written correctly). */
export function wrongStrokeMistake(ref: Reference, rand: () => number): Mistake | null {
  if (ref.strokes.length < 2) return null;
  const k = pickIndex(rand, 0, ref.strokes.length - 1);
  const s = writeInRefSpace(ref, rand, 0.1);
  s[k] = s[k + 1]!;
  return { strokes: place(s, rand), target: k, expect: 'wrongStroke' };
}

/** Slides a stroke so its middle lands on an earlier, angled stroke it shouldn't touch at all. */
export function addCrossing(ref: Reference, rand: () => number): Mistake | null {
  const related = (a: number, b: number) => ref.relations.some((r) => (r.a === a && r.b === b) || (r.a === b && r.b === a));
  const heading = (m: Point[], t: number) => angleOf(pointAt(m, Math.max(0, t - 0.15)), pointAt(m, Math.min(1, t + 0.15)));
  for (let k = 1; k < ref.strokes.length; k++) {
    const km = ref.strokes[k]!.median;
    if (len(km) < 150) continue;
    for (let j = 0; j < k; j++) {
      if (related(k, j)) continue;
      const jm = ref.strokes[j]!.median;
      const c = closestApproach(km, jm);
      if (c.dist > 260 || c.tb < 0.25 || c.tb > 0.75 || len(jm) < 150) continue;
      // Only strokes that meet at an angle can cross; sliding parallel strokes together just overlaps them.
      if (Math.abs(Math.sin(heading(km, 0.5) - heading(jm, c.tb))) < Math.sin(Math.PI / 4)) continue;
      const mid = pointAt(km, 0.5), pj = pointAt(jm, c.tb);
      const s = writeInRefSpace(ref, rand, 0.1);
      s[k] = writeStroke(km.map((p) => ({ x: p.x + pj.x - mid.x, y: p.y + pj.y - mid.y })), rand);
      return { strokes: place(s, rand), target: k, expect: 'shouldNotCross' };
    }
  }
  return null;
}

/** Shortens the later stroke of the first crossing so it stops well short of the stroke it should cross. */
export function removeCrossing(ref: Reference, rand: () => number): Mistake | null {
  const rel = ref.relations.find((r) => r.kind === 'cross');
  if (!rel) return null;
  const k = Math.max(rel.a, rel.b), j = Math.min(rel.a, rel.b);
  const km = ref.strokes[k]!.median;
  const c = closestApproach(km, ref.strokes[j]!.median);
  const L = len(km), gap = 90 / L;
  const keepStart = c.ta >= 0.5;
  const from = keepStart ? 0 : Math.min(1, c.ta + gap), to = keepStart ? Math.max(0, c.ta - gap) : 1;
  if (to - from < 0.15) return null;
  const part = resample(Array.from({ length: 41 }, (_, i) => pointAt(km, from + ((to - from) * i) / 40)), 40);
  const s = writeInRefSpace(ref, rand, 0.1);
  s[k] = writeStroke(part, rand, { overshoot: 0 });
  // A shortened stroke whose ink still reaches the other stroke is told to stick out past it: also right.
  return { strokes: place(s, rand), target: k, expect: 'shouldCross', alsoAccept: ['shouldStickOut'] };
}

/** The part of a median between arc-length fractions `from` and `to`. */
function medianPart(m: Point[], from: number, to: number): Point[] {
  const total = len(m);
  const inside = m.filter((_, k) => {
    const at = len(m.slice(0, k + 1)) / total;
    return at > from && at < to;
  });
  return [pointAt(m, from), ...inside, pointAt(m, to)];
}

/** A split's first piece is at least this much of the stroke: an earlier corner is a lead-in, not a part. */
const SPLIT_MIN_PREFIX = 0.2;

/**
 * Writes a stroke that turns a corner as two strokes, lifting the pen at its first corner (日's 横折 as 横,
 * 竖). Only a corner with a real part of the stroke on each side: a hook written on its own is a missed hook.
 * Like the other mistakes judged by where the stroke is, it targets a stroke after the frame is trusted.
 */
export function splitStroke(ref: Reference, rand: () => number): Mistake | null {
  const candidates = ref.strokes.filter((st) => st.index >= FIRST_FAIR && st.corners.length > 0 &&
    st.corners[0]! >= SPLIT_MIN_PREFIX && st.corners[0]! <= SPLIT_MAX_PREFIX).map((st) => st.index);
  if (!candidates.length) return null;
  const i = candidates[pickIndex(rand, 0, candidates.length)]!;
  const r = ref.strokes[i]!, c = r.corners[0]!;
  const s = writeInRefSpace(ref, rand, 0.1);
  const first = writeStroke(medianPart(r.median, 0, c), rand);
  const second = writeStroke(medianPart(r.median, c, 1), rand);
  s.splice(i, 1, first, second);
  return { strokes: place(s, rand), target: i, expect: 'splitStroke' };
}

/** Writes two consecutive strokes as one, the pen running straight from the end of the first to the start of the second. */
export function joinStrokes(ref: Reference, rand: () => number): Mistake | null {
  if (ref.strokes.length < 2) return null;
  const k = pickIndex(rand, 0, ref.strokes.length - 1);
  const s = writeInRefSpace(ref, rand, 0.1);
  const both = [...ref.strokes[k]!.median, ...ref.strokes[k + 1]!.median];
  s.splice(k, 2, writeStroke(both, rand, { points: 80 }));
  return { strokes: place(s, rand), target: k, expect: 'joinedStrokes' };
}

/** Adds a flick to the end of a long stroke that has no hook. */
export function addHook(ref: Reference, rand: () => number): Mistake | null {
  const candidates = ref.strokes.filter((st) => !st.endHook && !st.hookOptional && st.length >= 300).map((st) => st.index);
  if (!candidates.length) return null;
  const i = candidates[pickIndex(rand, 0, candidates.length)]!;
  const m = ref.strokes[i]!.median;
  const end = m[m.length - 1]!, before = pointAt(m, 1 - 30 / len(m));
  const a = angleOf(before, end) + (rand() < 0.5 ? 1 : -1) * (100 * Math.PI) / 180;
  const flick = { x: end.x + 70 * Math.cos(a), y: end.y + 70 * Math.sin(a) };
  const s = writeInRefSpace(ref, rand, 0.1);
  s[i] = writeStroke([...m, flick], rand, { overshoot: 0 });
  return { strokes: place(s, rand), target: i, expect: 'extraHook' };
}

// ---------------------------------------------------------------------------------------------------
// Natural variation: correct writing that is still not the font. Every limit is the most a stroke or
// the character is moved; each draw picks uniformly within it.

export interface Variation {
  /** Each stroke's length scaled by up to ± this fraction, about its middle. */
  length: number;
  /** Each stroke turned by up to ± this many degrees, about its middle. */
  angleDeg: number;
  /** Each stroke moved by up to this many box units, in any direction. */
  shift: number;
  /** The character's width-to-height ratio multiplied or divided by up to this (1 = unchanged). */
  aspect: number;
  /** Horizontal slant: x moves by up to ± this times the height above or below the middle. */
  shear: number;
  /** Size of the whole character, as a range of scales. */
  scale: [number, number];
  /** The whole character moved by up to ± this many units on each axis. */
  offset: number;
  /**
   * Parts of the character drawn in other proportions (a wider 亻, a 方 set lower): a smooth displacement,
   * up to this many units on each axis, that varies across the character.
   */
  drift: number;
  /** Sideways hand wobble and over- or undershoot at each end, in units. */
  wobble: number;
  overshoot: number;
}

export const NO_VARIATION: Variation = {
  length: 0, angleDeg: 0, shift: 0, aspect: 1, shear: 0, scale: [1, 1], offset: 0, drift: 0, wobble: 0, overshoot: 0,
};

/** A reasonable learner: nothing a teacher would mark wrong. */
export const NATURAL_VARIATION: Variation = {
  length: 0.15, angleDeg: 6, shift: 25, aspect: 1.15, shear: 0.08, scale: [0.7, 1], offset: 60, drift: 40, wobble: 8, overshoot: 10,
};

const centroid = (m: Point[]): Point =>
  m.reduce((acc, p) => ({ x: acc.x + p.x / m.length, y: acc.y + p.y / m.length }), { x: 0, y: 0 });

/** The whole reference written by hand with the variation given, in learner box units. */
export function writeVaried(ref: Reference, rand: () => number, v: Variation): TimedPoint[][] {
  const sym = () => rand() * 2 - 1;
  const strokes = ref.strokes.map((s) => {
    const c = centroid(s.median);
    const k = 1 + sym() * v.length, a = (sym() * v.angleDeg * Math.PI) / 180;
    const r = Math.sqrt(rand()) * v.shift, dir = rand() * 2 * Math.PI;
    const cos = Math.cos(a), sin = Math.sin(a);
    const moved = s.median.map((p) => {
      const x = (p.x - c.x) * k, y = (p.y - c.y) * k;
      return { x: c.x + cos * x - sin * y + r * Math.cos(dir), y: c.y + sin * x + cos * y + r * Math.sin(dir) };
    });
    return v.wobble === 0 && v.overshoot === 0
      ? resample(moved, 40).map((p, i) => ({ ...p, t: i * 8 }))
      : writeStroke(moved, rand, { wobble: v.wobble, overshoot: v.overshoot });
  });
  const all = ref.strokes.flatMap((s) => s.median);
  const xs = all.map((p) => p.x), ys = all.map((p) => p.y);
  const mid = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
  const ratio = v.aspect ** sym(), sx = Math.sqrt(ratio), sy = 1 / Math.sqrt(ratio);
  const shear = sym() * v.shear;
  const size = v.scale[0] + rand() * (v.scale[1] - v.scale[0]);
  const ox = sym() * v.offset, oy = sym() * v.offset;
  // Drift: smooth low-frequency displacement (under one sine period across the character). Horizontal
  // drift varies across x (one side wider); vertical drift varies across both x and y (one side lower).
  const wave = (amp: number) => ({ amp: sym() * amp, freq: 0.5 + rand(), phase: rand() * 2 * Math.PI });
  const wx = wave(v.drift), wyx = wave(v.drift / 2), wyy = wave(v.drift / 2);
  const spanX = Math.max(1, Math.max(...xs) - Math.min(...xs)), spanY = Math.max(1, Math.max(...ys) - Math.min(...ys));
  const at = (w: ReturnType<typeof wave>, u: number) => w.amp * Math.sin(Math.PI * w.freq * u + w.phase);
  const drift = (p: Point): Point => {
    const u = (p.x - mid.x) / spanX, w = (p.y - mid.y) / spanY;
    return { x: p.x + at(wx, u), y: p.y + at(wyx, u) + at(wyy, w) };
  };
  return strokes.map((st) => st.map((q) => {
    const p = drift(q);
    const x = (p.x - mid.x) * sx, y = (p.y - mid.y) * sy;
    return { x: mid.x + size * (x + shear * y) + ox, y: mid.y + size * y + oy, t: q.t };
  }));
}
