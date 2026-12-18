import { fitAffine, fitFrame, toRef, toUser, mapStroke, uniformFrame, frameScale } from '../src/grader/frame';
import type { Frame } from '../src/grader/types';
import { thresholds } from '../src/grader/strictness';
import { text } from '../src/grader/messages';
import { resample } from '../src/grader/geometry';
import { prepareReference } from '../src/grader/reference';
import { loadRaw } from './helpers';

test('fitFrame recovers a uniform scale and translation', () => {
  const f = uniformFrame(0.5, 100, 40);
  const a = [{ x: 100, y: 200 }, { x: 600, y: 260 }];
  const b = [{ x: 500, y: 100 }, { x: 480, y: 900 }, { x: 300, y: 950 }];
  const got = fitFrame([{ ref: a, user: mapStroke(f, a, 'toUser') }, { ref: b, user: mapStroke(f, b, 'toUser') }]);
  expect(frameScale(got)).toBeCloseTo(0.5, 6);
  expect(got.tx).toBeCloseTo(100, 6);
  expect(got.ty).toBeCloseTo(40, 6);
});

test('toRef inverts toUser', () => {
  const f = uniformFrame(0.7, -30, 55);
  const p = { x: 123, y: 456 };
  const back = toRef(f, toUser(f, p));
  expect(back.x).toBeCloseTo(p.x); expect(back.y).toBeCloseTo(p.y);
});

test('strictness interpolates between lenient and strict', () => {
  expect(thresholds(0).posWrong).toBe(200);
  expect(thresholds(1).posWrong).toBe(100);
  expect(thresholds(0.5).autoHintAfter).toBe(2);
  expect(thresholds().posClose).toBeCloseTo(65);
});

test('message copy', () => {
  expect(text('start', { dir: 'higher' }, 'wrong')).toBe('Start higher');
  expect(text('start', { dir: 'higher' }, 'close')).toBe('Start a bit higher');
  expect(text('order', { n: 3, m: 4 })).toBe('Strokes 3 and 4 are in the wrong order');
  expect(text('shouldStickOut', { n: 1 })).toBe('This stroke should stick out past stroke 1');
  expect(text('drift', { dir: 'left' })).toBe('Your character is drifting left');
});

test('a sheared, stretched frame maps a point there and back', () => {
  const f: Frame = { a: 0.6, b: 0.12, c: 0, d: 1.5, tx: 40, ty: -20 };
  const p = { x: 300, y: 700 };
  const back = toRef(f, toUser(f, p));
  expect(back.x).toBeCloseTo(300, 6); expect(back.y).toBeCloseTo(700, 6);
});

test('frameScale is the square root of the area scale', () => {
  expect(frameScale(uniformFrame(0.5, 10, 10))).toBeCloseTo(0.5);
  expect(frameScale({ a: 0.5, b: 0, c: 0, d: 2, tx: 0, ty: 0 })).toBeCloseTo(1);
});

const DA = prepareReference(loadRaw('打'));
const STRETCH: Frame = { a: 0.6, b: 0.12, c: 0, d: 1.5, tx: 40, ty: -20 };
const rel = (got: number, want: number) => expect(Math.abs(got - want)).toBeLessThanOrEqual(0.02 * Math.abs(want));
const abs = (got: number, want: number) => expect(Math.abs(got - want)).toBeLessThanOrEqual(3);

test('fitAffine recovers a stretched, slanted frame', () => {
  const pairs = DA.strokes.map((s) => ({ ref: s.median, user: mapStroke(STRETCH, s.median, 'toUser') }));
  const got = fitAffine(pairs);
  rel(got.a, 0.6); rel(got.b, 0.12); rel(got.d, 1.5); abs(got.tx, 40); abs(got.ty, -20);
});

test('one stroke far out of place hardly moves the fit', () => {
  const pairs = DA.strokes.map((s, i) => {
    const user = mapStroke(STRETCH, s.median, 'toUser');
    return { ref: s.median, user: i === 3 ? user.map((p) => ({ ...p, x: p.x + 200 })) : user };
  });
  const got = fitAffine(pairs);
  expect(Math.abs(got.tx - 40)).toBeLessThan(15);
  expect(Math.abs(got.ty + 20)).toBeLessThan(15);
  expect(Math.abs(got.a - 0.6)).toBeLessThan(0.1);
  expect(Math.abs(got.d - 1.5)).toBeLessThan(0.2);
});

test('fitAffine never returns a singular matrix', () => {
  const line = [{ x: 0, y: 0 }, { x: 100, y: 100 }, { x: 200, y: 200 }];
  for (const user of [line, [{ x: 5, y: 5 }, { x: 5, y: 5 }], [{ x: 0, y: 0 }, { x: 100, y: 0 }]]) {
    const f = fitAffine([{ ref: line, user }]);
    expect(Math.abs(f.a * f.d - f.b * f.c)).toBeGreaterThan(1e-6);
    expect(Object.values(f).every(Number.isFinite)).toBe(true);
  }
});

test('fitAffine clamps rotation, shear and axis ratio, then refits the translation', () => {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const cases: { name: string; m: Omit<Frame, 'tx' | 'ty'> }[] = [
    { name: 'rotation 25°', m: { a: Math.cos(rad(25)), b: -Math.sin(rad(25)), c: Math.sin(rad(25)), d: Math.cos(rad(25)) } },
    { name: 'shear 0.6', m: { a: 1, b: 0.6, c: 0, d: 1 } },
    { name: 'axis ratio 9', m: { a: 3, b: 0, c: 0, d: 1 / 3 } },
  ];
  const ref = DA.strokes.flatMap((s) => s.median);
  for (const { name, m } of cases) {
    const f: Frame = { ...m, tx: 90, ty: -40 };
    const got = fitAffine([{ ref, user: mapStroke(f, ref, 'toUser') }]);
    const p = Math.hypot(got.a, got.c), s = (got.a * got.d - got.b * got.c) / p;
    const theta = Math.atan2(got.c, got.a), shear = ((got.a * got.b + got.c * got.d) / p) / s, ratio = p / s;
    expect(Math.abs(theta), name).toBeLessThanOrEqual(rad(12) + 1e-9);
    expect(Math.abs(shear), name).toBeLessThanOrEqual(0.35 + 1e-9);
    expect(Math.sqrt(ratio), name).toBeGreaterThanOrEqual(0.5 - 1e-9);
    expect(Math.sqrt(ratio), name).toBeLessThanOrEqual(2 + 1e-9);
    // The offending quantity sits at its limit.
    if (name === 'rotation 25°') expect(theta).toBeCloseTo(rad(12), 6);
    if (name === 'shear 0.6') expect(shear).toBeCloseTo(0.35, 6);
    if (name === 'axis ratio 9') expect(ratio).toBeCloseTo(4, 6);
    // Translation refitted: the mapped reference centroid is the learner centroid.
    const rs = resample(ref, 16), us = resample(mapStroke(f, ref, "toUser"), 16);
    const mean = (pts: { x: number; y: number }[]) => ({ x: pts.reduce((t, q) => t + q.x, 0) / pts.length, y: pts.reduce((t, q) => t + q.y, 0) / pts.length });
    const mapped = mean(rs.map((q) => toUser(got, q))), want = mean(us);
    expect(Math.abs(mapped.x - want.x), name).toBeLessThan(1);
    expect(Math.abs(mapped.y - want.y), name).toBeLessThan(1);
  }
});
