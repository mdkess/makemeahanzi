import { prepareReference } from '../src/grader/reference';
import { hungarian } from '../src/grader/hungarian';
import { gradeFree } from '../src/grader/free';
import { frameScale, mapStroke, uniformFrame } from '../src/grader/frame';
import { closestApproach, pointAt, resample } from '../src/grader/geometry';
import { mulberry32 } from '../src/bench/rng';
import { NO_VARIATION, writeStroke, writeVaried } from '../src/bench/synth';
import type { TimedPoint } from '../src/grader/types';
import { loadRaw } from './helpers';

const R = prepareReference(loadRaw('打'));
const F = uniformFrame(0.6, 150, 120);
const written = (seed: number): TimedPoint[][] => {
  const rand = mulberry32(seed);
  return R.strokes.map((s) => mapStroke(F, writeStroke(s.median, rand), 'toUser'));
};

test('hungarian finds the cheapest assignment', () => {
  expect(hungarian([[4, 1, 3], [2, 0, 5], [3, 2, 2]])).toEqual([1, 0, 2]);
});

test('打 written in order, small and offset, passes cleanly', () => {
  const res = gradeFree(R, written(1), {});
  expect(res.assignment).toEqual([0, 1, 2, 3, 4]);
  for (const g of res.grades) expect(['ok', 'close']).toContain(g?.severity);
  expect(res.orderIssues).toEqual([]);
  expect(res.missing).toEqual([]);
  expect(res.extra).toEqual([]);
});

test('swapping strokes 3 and 4 is an order mistake, still matched correctly', () => {
  const s = written(2);
  const res = gradeFree(R, [s[0]!, s[1]!, s[3]!, s[2]!, s[4]!], {});
  expect(res.assignment).toEqual([0, 1, 3, 2, 4]);
  expect(res.orderIssues.map((f) => f.text)).toEqual(['Strokes 3 and 4 are in the wrong order']);
});

test('a missing stroke is reported', () => {
  const s = written(3);
  const res = gradeFree(R, [s[0]!, s[1]!, s[3]!, s[4]!], {});
  expect(res.missing).toEqual([2]);
});

test('an extra stroke is reported and graded wrong', () => {
  const s = written(4);
  const stray: TimedPoint[] = [{ x: 40, y: 960, t: 0 }, { x: 140, y: 1000, t: 80 }];
  const res = gradeFree(R, [...s, stray], {});
  expect(res.extra).toEqual([5]);
  expect(res.grades[5]?.severity).toBe('wrong');
});

test('扌 written like 干 fails the vertical: should stick out', () => {
  const s = written(5);
  const vRef = R.strokes[1]!.median;
  const cross = pointAt(vRef, closestApproach(vRef, R.strokes[0]!.median).ta);
  const start = vRef[0]!;
  const moved = mapStroke(F, writeStroke(vRef.map((p) => ({ x: p.x + cross.x - start.x, y: p.y + cross.y - start.y })), mulberry32(6)), 'toUser');
  const res = gradeFree(R, [s[0]!, moved, s[2]!, s[3]!, s[4]!], {});
  expect(res.grades[1]?.severity).toBe('wrong');
  expect(res.grades[1]?.checks.some((c) => c.feedback?.id === 'shouldStickOut')).toBe(true);
});

test('review fix 3: one reversed stroke does not skew the frame for the others', () => {
  const s = written(8);
  s[1] = [...s[1]!].reverse();
  const res = gradeFree(R, s, {});
  expect(frameScale(res.frame)).toBeCloseTo(0.6, 1);
  expect(res.grades[1]?.checks.find((c) => c.check === 'direction')?.severity).toBe('wrong');
  for (const u of [0, 2, 3, 4]) expect(res.grades[u]?.severity, `stroke ${u + 1}`).not.toBe('wrong');
});

test('a character written small in a corner, tall and narrow, slanted and turned 8° reads', () => {
  const rand = mulberry32(7);
  const strokes = writeVaried(R, rand, { ...NO_VARIATION, wobble: 6 });
  const rot = (8 * Math.PI) / 180, cos = Math.cos(rot), sin = Math.sin(rot);
  const moved = strokes.map((s) => s.map((p) => {
    const x0 = p.x * 0.6, y0 = p.y * 1.5;
    const x1 = x0 + 0.2 * y0;
    return { ...p, x: 200 + 0.35 * (cos * x1 - sin * y0), y: 200 + 0.35 * (sin * x1 + cos * y0) };
  }));
  const res = gradeFree(R, moved, {});
  expect(res.assignment).toEqual([0, 1, 2, 3, 4]);
  expect(res.missing).toEqual([]);
  expect(res.extra).toEqual([]);
});

test('打 small in a corner, tall, narrow, slanted 0.2 and turned 8° reads, with no reader issue', () => {
  const rot = (8 * Math.PI) / 180, cos = Math.cos(rot), sin = Math.sin(rot);
  const moved = R.strokes.map((st) => resample(st.median, 30).map((p, i) => {
    const x0 = p.x * 0.6, y0 = p.y * 1.5, x1 = x0 + 0.2 * y0;
    return { x: 200 + 0.35 * (cos * x1 - sin * y0), y: 200 + 0.35 * (sin * x1 + cos * y0), t: i * 8 };
  }));
  const res = gradeFree(R, moved, {});
  expect(res.reader.issues.map((f) => f.text)).toEqual([]);
  expect(res.reader.reads).toBe(true);
});
