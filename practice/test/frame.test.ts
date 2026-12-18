import { fitFrame, toRef, toUser, mapStroke, uniformFrame, frameScale } from '../src/grader/frame';
import type { Frame } from '../src/grader/types';
import { thresholds } from '../src/grader/strictness';
import { text } from '../src/grader/messages';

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

import { fitAffine } from '../src/grader/frame';
import { prepareReference } from '../src/grader/reference';
import { loadRaw } from './helpers';

const DA = prepareReference(loadRaw('打'));
const STRETCH: Frame = { a: 0.6, b: 0.12, c: 0, d: 1.5, tx: 40, ty: -20 };
const near = (got: number, want: number) => expect(Math.abs(got - want)).toBeLessThanOrEqual(Math.max(3, 0.02 * Math.abs(want)));

test('fitAffine recovers a stretched, slanted frame', () => {
  const pairs = DA.strokes.map((s) => ({ ref: s.median, user: mapStroke(STRETCH, s.median, 'toUser') }));
  const got = fitAffine(pairs);
  near(got.a, 0.6); near(got.b, 0.12); near(got.d, 1.5); near(got.tx, 40); near(got.ty, -20);
});

test('one stroke far out of place hardly moves the fit', () => {
  const pairs = DA.strokes.map((s, i) => {
    const user = mapStroke(STRETCH, s.median, 'toUser');
    return { ref: s.median, user: i === 3 ? user.map((p) => ({ ...p, x: p.x + 200 })) : user };
  });
  expect(Math.abs(fitAffine(pairs).tx - 40)).toBeLessThan(15);
});

test('fitAffine never returns a singular matrix', () => {
  const line = [{ x: 0, y: 0 }, { x: 100, y: 100 }, { x: 200, y: 200 }];
  for (const user of [line, [{ x: 5, y: 5 }, { x: 5, y: 5 }], [{ x: 0, y: 0 }, { x: 100, y: 0 }]]) {
    const f = fitAffine([{ ref: line, user }]);
    expect(Math.abs(f.a * f.d - f.b * f.c)).toBeGreaterThan(1e-6);
    expect(Object.values(f).every(Number.isFinite)).toBe(true);
  }
});
