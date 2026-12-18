import { prepareReference } from '../src/grader/index';
import { angleOf, dist, polylineLength } from '../src/grader/geometry';
import { mulberry32 } from '../src/bench/rng';
import { gradeEveryStroke } from '../src/bench/replay';
import { NO_VARIATION, writeVaried } from '../src/bench/synth';
import { loadRaw } from './helpers';

const ref = (ch: string) => prepareReference(loadRaw(ch));
const ends = (s: { x: number; y: number }[]) => [s[0]!, s[s.length - 1]!] as const;

test('with no variation, each stroke is written where the reference has it', () => {
  const r = ref('永');
  const strokes = writeVaried(r, mulberry32(1), NO_VARIATION);
  strokes.forEach((s, i) => {
    const [a, b] = ends(s), [ra, rb] = ends(r.strokes[i]!.median);
    expect(dist(a, ra), `stroke ${i + 1} start`).toBeLessThan(2);
    expect(dist(b, rb), `stroke ${i + 1} end`).toBeLessThan(2);
  });
});

test('length and angle vary each stroke within the limits given, and no further', () => {
  const r = ref('永');
  for (let seed = 1; seed <= 20; seed++) {
    const strokes = writeVaried(r, mulberry32(seed), { ...NO_VARIATION, length: 0.2, angleDeg: 10 });
    strokes.forEach((s, i) => {
      const m = r.strokes[i]!.median;
      const ratio = polylineLength(s) / polylineLength(m);
      expect(ratio).toBeGreaterThanOrEqual(0.8 - 0.01);
      expect(ratio).toBeLessThanOrEqual(1.2 + 0.01);
      const [a, b] = ends(s), [ra, rb] = ends(m);
      const turn = Math.abs((((angleOf(a, b) - angleOf(ra, rb)) * 180) / Math.PI + 540) % 360 - 180);
      expect(turn).toBeLessThanOrEqual(10 + 0.5);
    });
  }
});

test('the whole character is stretched or squashed by up to the aspect given', () => {
  const r = ref('仿');
  const box = (pts: { x: number; y: number }[]) => {
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    return (Math.max(...xs) - Math.min(...xs)) / (Math.max(...ys) - Math.min(...ys));
  };
  const before = box(r.strokes.flatMap((s) => s.median));
  const ratios = Array.from({ length: 20 }, (_, seed) =>
    box(writeVaried(r, mulberry32(seed), { ...NO_VARIATION, aspect: 1.3 }).flat()) / before);
  for (const q of ratios) expect(q).toBeGreaterThan(1 / 1.3 - 0.02), expect(q).toBeLessThan(1.3 + 0.02);
  expect(Math.max(...ratios)).toBeGreaterThan(1.15);
  expect(Math.min(...ratios)).toBeLessThan(1 / 1.15);
});

test('every stroke is graded, even after one the grader calls wrong', () => {
  const r = ref('仿');
  const strokes = writeVaried(r, mulberry32(5), NO_VARIATION);
  // Stroke 2 drawn backwards: wrong, but the rest still get graded against the strokes before them.
  strokes[1] = [...strokes[1]!].reverse();
  const grades = gradeEveryStroke(r, strokes, { strictness: 0.5 });
  expect(grades).toHaveLength(6);
  expect(grades[1]!.severity).toBe('wrong');
  expect(grades.slice(2).every((g) => g.severity !== 'wrong')).toBe(true);
});

test('an exact trace of the reference gets no notes at all', () => {
  const chars = ['仿', '口', '日', '天', '的', '是', '我', '你', '好', '国', '永', '喷', '曹', '说', '起', '病'];
  const notes: string[] = [];
  for (const ch of chars) {
    const r = ref(ch);
    gradeEveryStroke(r, writeVaried(r, mulberry32(1), NO_VARIATION), { strictness: 0.5 }).forEach((g, i) => {
      for (const c of g.checks) if (c.severity !== 'ok') notes.push(`${ch} stroke ${i + 1}: ${c.feedback?.id} ${JSON.stringify(c.detail)}`);
    });
  }
  expect(notes).toEqual([]);
});

test('proportion drift moves parts of the character by up to the amount given, smoothly', () => {
  const r = ref('仿');
  const flat = writeVaried(r, mulberry32(2), NO_VARIATION).flat();
  let moved = 0;
  for (let seed = 1; seed <= 10; seed++) {
    const warped = writeVaried(r, mulberry32(seed), { ...NO_VARIATION, drift: 60 }).flat();
    warped.forEach((p, i) => {
      const d = dist(p, flat[i]!);
      expect(d).toBeLessThanOrEqual(60 * Math.SQRT2 + 1);
      moved = Math.max(moved, d);
    });
  }
  expect(moved).toBeGreaterThan(30);
});

