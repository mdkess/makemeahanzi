import {
  resample, closestApproach, frechet, turnDeg, normalizeCurve, polylineLength, meanAligned, pointAt,
} from '../src/grader/geometry';

test('resample spaces points evenly by arc length', () => {
  const r = resample([{ x: 0, y: 0 }, { x: 10, y: 0 }], 11);
  expect(r.map((p) => Math.round(p.x * 1e6) / 1e6)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
});

test('resample of a single point repeats it', () => {
  expect(resample([{ x: 3, y: 4 }], 5)).toEqual(Array(5).fill({ x: 3, y: 4 }));
});

test('closestApproach finds the crossing of an X', () => {
  const c = closestApproach([{ x: 0, y: 0 }, { x: 10, y: 10 }], [{ x: 0, y: 10 }, { x: 10, y: 0 }]);
  expect(c.dist).toBeCloseTo(0);
  expect(c.ta).toBeCloseTo(0.5);
  expect(c.tb).toBeCloseTo(0.5);
});

test('closestApproach of parallel lines is their separation', () => {
  const c = closestApproach([{ x: 0, y: 0 }, { x: 10, y: 0 }], [{ x: 0, y: 5 }, { x: 10, y: 5 }]);
  expect(c.dist).toBeCloseTo(5);
});

test('frechet is zero for identical curves and equals a uniform shift', () => {
  const p = [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 10, y: 0 }];
  expect(frechet(p, p)).toBe(0);
  expect(frechet(p, p.map((q) => ({ x: q.x, y: q.y + 3 })))).toBeCloseTo(3);
});

test('turnDeg is signed in y-down screen coordinates', () => {
  expect(turnDeg({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 })).toBeCloseTo(90);
  expect(turnDeg({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: -1 })).toBeCloseTo(-90);
});

test('normalizeCurve centers on the origin with unit RMS radius', () => {
  const n = normalizeCurve([{ x: 100, y: 100 }, { x: 300, y: 140 }, { x: 420, y: 400 }]);
  const cx = n.reduce((s, p) => s + p.x, 0) / n.length;
  const cy = n.reduce((s, p) => s + p.y, 0) / n.length;
  const rms = Math.sqrt(n.reduce((s, p) => s + p.x * p.x + p.y * p.y, 0) / n.length);
  expect(cx).toBeCloseTo(0); expect(cy).toBeCloseTo(0); expect(rms).toBeCloseTo(1);
});

test('length, pointAt and meanAligned agree on a straight line', () => {
  const line = [{ x: 0, y: 0 }, { x: 30, y: 40 }];
  expect(polylineLength(line)).toBeCloseTo(50);
  expect(pointAt(line, 0.5)).toEqual({ x: 15, y: 20 });
  expect(meanAligned(line, line.map((p) => ({ x: p.x + 6, y: p.y + 8 })))).toBeCloseTo(10);
});
