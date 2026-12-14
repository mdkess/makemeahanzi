import { prepareReference } from '../src/grader/reference';
import { gradeStroke } from '../src/grader/checks';
import { mapStroke } from '../src/grader/frame';
import { polylineLength, pointAt, resample } from '../src/grader/geometry';
import { mulberry32 } from '../src/bench/rng';
import { writeStroke } from '../src/bench/synth';
import type { Point, TimedPoint } from '../src/grader/types';
import { loadRaw } from './helpers';

const R = prepareReference(loadRaw('打'));
const I = { scale: 1, tx: 0, ty: 0 };
const timed = (pts: Point[]): TimedPoint[] => pts.map((p, i) => ({ x: p.x, y: p.y, t: i * 8 }));
const exact = (i: number) => timed(resample(R.strokes[i]!.median, 40));
const shift = (pts: TimedPoint[], dx: number, dy: number) => pts.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy }));
/** The first `fraction` of a median, by length. */
const prefix = (m: Point[], fraction: number): Point[] => resample(
  [m[0]!, ...m.filter((_, k) => polylineLength(m.slice(0, k + 1)) < fraction * polylineLength(m)), pointAt(m, fraction)], 40);

test('a correct stroke is ok', () => {
  const g = gradeStroke(R, 0, writeStroke(R.strokes[0]!.median, mulberry32(1)), I, true, {});
  expect(g.severity).toBe('ok');
});

test('a reversed stroke is wrong: direction', () => {
  const g = gradeStroke(R, 0, [...exact(0)].reverse(), I, true, {});
  expect(g.severity).toBe('wrong');
  expect(g.feedback?.id).toBe('direction');
});

test('cutting off the hook is wrong: missed the hook', () => {
  const s = R.strokes[1]!;
  const cut = prefix(s.median, 1 - s.endHook!.tailLength / s.length);
  const g = gradeStroke(R, 1, timed(cut), I, true, {});
  expect(g.severity).toBe('wrong');
  expect(g.feedback?.id).toBe('missedHook');
});

test('starting far too low is wrong; a little low is close', () => {
  const far = gradeStroke(R, 0, shift(exact(0), 0, 160), I, true, {});
  expect(far.severity).toBe('wrong');
  expect(far.feedback).toMatchObject({ id: 'start', text: 'Start higher' });
  const near = gradeStroke(R, 0, shift(exact(0), 0, 80), I, true, {});
  expect(near.severity).toBe('close');
  expect(near.feedback).toMatchObject({ id: 'start', text: 'Start a bit higher' });
});

test('a stroke at 45% length is too short', () => {
  const g = gradeStroke(R, 0, timed(prefix(R.strokes[0]!.median, 0.45)), I, true, {});
  expect(g.severity).toBe('wrong');
  expect(g.checks.find((c) => c.check === 'length')).toMatchObject({ severity: 'wrong', feedback: { id: 'tooShort' } });
});

test('a whole character written small and offset grades ok in its own frame', () => {
  const F = { scale: 0.5, tx: 300, ty: 200 };
  const rand = mulberry32(3);
  R.strokes.forEach((s, i) => {
    const g = gradeStroke(R, i, mapStroke(F, writeStroke(s.median, rand), 'toUser'), F, true, {});
    expect(g.severity, `stroke ${i + 1}`).toBe('ok');
  });
});

test('Review Focus 1: taps and tiny strokes are graded, not thrown', () => {
  const tap = gradeStroke(R, 0, [{ x: 300, y: 160, t: 0 }], I, false, {});
  expect(tap.severity).not.toBe('ok');
  const tiny = gradeStroke(R, 0, [{ x: 300, y: 160, t: 0 }, { x: 306, y: 160, t: 8 }], I, false, {});
  expect(tiny.severity).not.toBe('ok');
});

test('Review Focus 5: point density does not change the verdict', () => {
  for (const ch of ['人', '打', '我']) {
    const ref = prepareReference(loadRaw(ch));
    ref.strokes.forEach((s, i) => {
      const dense = writeStroke(s.median, mulberry32(10 + i), { points: 200 });
      const every = (k: number) => dense.filter((_, j) => j % k === 0 || j === dense.length - 1);
      const base = gradeStroke(ref, i, every(5), I, true, {}).severity;
      const sparse = gradeStroke(ref, i, timed(resample(dense, 16)), I, true, {}).severity;
      const doubled = gradeStroke(ref, i, dense.flatMap((p) => [p, { ...p }]), I, true, {}).severity;
      expect(sparse, `${ch} stroke ${i + 1} sparse`).toBe(base);
      expect(doubled, `${ch} stroke ${i + 1} doubled`).toBe(base);
    });
  }
});

test('a curved hook stroke with its flick cut off is missed, even though the curve remains', () => {
  for (const [ch, n] of [['乙', 1], ['九', 2], ['于', 3], ['勺', 2]] as const) {
    const ref = prepareReference(loadRaw(ch));
    const s = ref.strokes[n - 1]!;
    const cut = prefix(s.median, 1 - s.endHook!.tailLength / s.length);
    const g = gradeStroke(ref, n - 1, timed(cut), I, true, {});
    expect(g.checks.find((c) => c.check === 'hook')?.severity, `${ch} stroke ${n}`).toBe('wrong');
    const whole = gradeStroke(ref, n - 1, writeStroke(s.median, mulberry32(n)), I, true, {});
    expect(whole.checks.find((c) => c.check === 'hook')?.severity, `${ch} stroke ${n} intact`).toBe('ok');
  }
});
