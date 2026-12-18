import { readFileSync } from 'node:fs';
import { gradeStroke } from '../src/grader/checks';
import { IDENTITY, mapStroke, uniformFrame } from '../src/grader/frame';
import { dist, pointAt, resample } from '../src/grader/geometry';
import { prepareReference } from '../src/grader/reference';
import type { Point, Reference, Severity, TimedPoint } from '../src/grader/types';
import { loadRaw } from './helpers';

const ref = (ch: string) => prepareReference(loadRaw(ch));
const timed = (pts: Point[]): TimedPoint[] => pts.map((p, i) => ({ x: p.x, y: p.y, t: i * 8 }));

/** The shape check's severity as its thresholds graded it (the stroke's verdict caps it at close). */
function shapeOf(r: Reference, i: number, pts: Point[]): Severity {
  return gradeStroke(r, i, timed(pts), IDENTITY, true, { strictness: 0.5 }).checks.find((c) => c.check === 'shape')!.graded!;
}

/** Arc-length position (0..1) of each point of a polyline. */
function fractions(m: Point[]): number[] {
  const along = [0];
  for (let i = 1; i < m.length; i++) along.push(along[i - 1]! + dist(m[i - 1]!, m[i]!));
  return along.map((a) => a / along[along.length - 1]!);
}

/** The stroke with everything after arc position `at` turned by `deg` about the point there. */
function turnAfter(m: Point[], at: number, deg: number): Point[] {
  const pts = resample(m, 60);
  const o = pointAt(pts, at), a = (deg * Math.PI) / 180;
  return pts.map((p, i) => (fractions(pts)[i]! <= at ? p
    : { x: o.x + (p.x - o.x) * Math.cos(a) - (p.y - o.y) * Math.sin(a), y: o.y + (p.x - o.x) * Math.sin(a) + (p.y - o.y) * Math.cos(a) }));
}

/** The stroke with the part between arc positions `from` and `to` stretched by `k`, the rest carried along. */
function stretchPart(m: Point[], from: number, to: number, k: number): Point[] {
  const pts = resample(m, 60), f = fractions(pts);
  const out = [pts[0]!];
  for (let i = 1; i < pts.length; i++) {
    const s = (f[i - 1]! + f[i]!) / 2 >= from && (f[i - 1]! + f[i]!) / 2 <= to ? k : 1;
    const p = out[i - 1]!;
    out.push({ x: p.x + (pts[i]!.x - pts[i - 1]!.x) * s, y: p.y + (pts[i]!.y - pts[i - 1]!.y) * s });
  }
  return out;
}

test('a stroke has one corner per fold, even where the font rounds or notches the corner', () => {
  const cases: [string, number, number][] = [
    ['一', 1, 0], ['人', 1, 0], ['尺', 1, 1], ['口', 2, 1], ['日', 2, 1], ['己', 1, 1], ['铁', 5, 1], ['月', 2, 2], ['万', 2, 2],
  ];
  for (const [ch, n, corners] of cases) expect(ref(ch).strokes[n - 1]!.corners, `${ch} stroke ${n}`).toHaveLength(corners);
});

test('a straight stroke tilted 15° is ok; 25° is close; 40° grades wrong', () => {
  const r = ref('一');
  expect(shapeOf(r, 0, turnAfter(r.strokes[0]!.median, 0, 15))).toBe('ok');
  expect(shapeOf(r, 0, turnAfter(r.strokes[0]!.median, 0, 25))).toBe('close');
  expect(shapeOf(r, 0, turnAfter(r.strokes[0]!.median, 0, -40))).toBe('wrong');
});

test('one part of a folded stroke drawn 40% longer is still the right shape (纟, 口)', () => {
  for (const [ch, n] of [['红', 1], ['口', 2]] as const) {
    const s = ref(ch).strokes[n - 1]!;
    const corner = s.corners[0]!;
    expect(shapeOf(ref(ch), n - 1, stretchPart(s.median, 0, corner, 1.4)), `${ch} first part`).toBe('ok');
    expect(shapeOf(ref(ch), n - 1, stretchPart(s.median, corner, 1, 1.4)), `${ch} second part`).toBe('ok');
  }
});

test('a fold drawn without its fold is a wrong shape (口)', () => {
  const r = ref('口');
  const m = r.strokes[1]!.median;
  expect(shapeOf(r, 1, [m[0]!, m[m.length - 1]!])).toBe('wrong');
});

test('a flick may leave at a steeper angle than the font; the second part of a fold may not (铁, 尺)', () => {
  const tie = ref('铁'), chi = ref('尺');
  const flick = tie.strokes[4]!, fold = chi.strokes[0]!;
  expect(shapeOf(tie, 4, turnAfter(flick.median, flick.corners[0]!, -30))).toBe('close');
  expect(shapeOf(chi, 0, turnAfter(fold.median, fold.corners[0]!, 40))).toBe('wrong');
});

test('real 竖提 attempts with a long vertical and a steep flick are close, not wrong (铁)', () => {
  const real = JSON.parse(readFileSync(new URL('./real/tie-stroke5.json', import.meta.url), 'utf8'));
  const frame = uniformFrame(0.9420610350300861, 50.03320808717149, -31.484272813303107);
  const r = ref('铁');
  for (const { attempt, points } of real.attempts) {
    expect(shapeOf(r, 4, mapStroke(frame, points, 'toRef')), `attempt ${attempt}`).not.toBe('wrong');
  }
});
