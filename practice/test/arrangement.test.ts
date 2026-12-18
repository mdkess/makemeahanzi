import { readFileSync } from 'node:fs';
import { gradeFree } from '../src/grader/free';
import { pointAt, resample } from '../src/grader/geometry';
import { gradeGuidedStroke, startGuided } from '../src/grader/guided';
import { prepareReference } from '../src/grader/reference';
import type { Point, Reference, StrokeGrade, TimedPoint } from '../src/grader/types';
import { gradeEveryStroke, replayEvery } from '../src/bench/replay';
import { mulberry32 } from '../src/bench/rng';
import { NATURAL_VARIATION, writeCharacter, writeVaried } from '../src/bench/synth';
import { loadRaw, timed } from './helpers';

const pool: string[] = JSON.parse(readFileSync('public/data/pool.json', 'utf8'));
const refs = new Map<string, Reference>();
const ref = (ch: string) => {
  if (!refs.has(ch)) refs.set(ch, prepareReference(loadRaw(ch)));
  return refs.get(ch)!;
};
const exact = (r: Reference, i: number) => timed(resample(r.strokes[i]!.median, 40));
const centroid = (pts: Point[]): Point =>
  pts.reduce((acc, p) => ({ x: acc.x + p.x / pts.length, y: acc.y + p.y / pts.length }), { x: 0, y: 0 });
/** Scales a stroke by `k` about the point `c`. */
const scaleAbout = (pts: TimedPoint[], c: Point, k: number) => pts.map((p) => ({ ...p, x: c.x + k * (p.x - c.x), y: c.y + k * (p.y - c.y) }));

/** Grades the strokes in guided mode, one after another, as the learner moves on after each. */
function guided(r: Reference, strokes: TimedPoint[][]): StrokeGrade[] {
  let state = startGuided(r);
  return strokes.map((s) => {
    const res = gradeGuidedStroke(state, s, {});
    state = res.state;
    return res.grade;
  });
}

test('土 with the bottom horizontal shorter than the top stops the bottom one', () => {
  const r = ref('土');
  const bottom = exact(r, 2);
  const shortened = scaleAbout(bottom, pointAt(bottom, 0.5), 0.4);
  const grades = guided(r, [exact(r, 0), exact(r, 1), shortened]);
  expect(grades[0]!.severity).not.toBe('wrong');
  expect(grades[1]!.severity).not.toBe('wrong');
  const g = grades[2]!;
  expect(g.severity).toBe('wrong');
  expect(g.checks.find((c) => c.check === 'lengthOrder' && c.severity === 'wrong')).toMatchObject({ role: 'reader' });
  expect(g.feedback?.text).toBe('This stroke should be longer than stroke 1');
});

test('a stroke drawn on the wrong side of another is stopped', () => {
  const r = ref('二');
  const first = exact(r, 0), second = exact(r, 1);
  const dy = centroid(first).y - 250 - centroid(second).y;
  const moved = second.map((p) => ({ ...p, y: p.y + dy }));
  const grades = guided(r, [first, moved]);
  expect(grades[0]!.severity).not.toBe('wrong');
  const g = grades[1]!;
  expect(g.severity).toBe('wrong');
  expect(g.checks.find((c) => c.check === 'arrangement' && c.severity === 'wrong')).toMatchObject({ role: 'reader' });
  expect(g.feedback?.text).toBe('This stroke should be below stroke 1');
});

test('no accumulation: a misplaced early stroke changes nothing later', () => {
  // 铁's 撇 moved down 90 runs through the start of the 横 that should only meet it, so the 横 sticks out
  // past it: a real error a reader sees, not accumulation. 60 keeps the meeting a meeting.
  const down: Record<string, number> = { 铁: 60 };
  const variants: [string, (s: TimedPoint[], ch: string) => TimedPoint[]][] = [
    ['shift down', (s, ch) => s.map((p) => ({ ...p, y: p.y + (down[ch] ?? 90) }))],
    ['scale 0.6', (s) => scaleAbout(s, centroid(s), 0.6)],
    ['scale 1.3', (s) => scaleAbout(s, centroid(s), 1.3)],
  ];
  /** The failing reader checks of strokes 2..n, as "s<n> <check>:<message>". */
  const readerFailures = (r: Reference, strokes: TimedPoint[][]) => replayEvery(r, strokes, {}).grades.flatMap((g, i) =>
    i === 0 ? [] : g.checks.filter((c) => c.role === 'reader' && c.severity === 'wrong')
      .map((c) => `s${i + 1} ${c.check}:${c.feedback?.id}`));
  for (const ch of ['三', '打', '铁', '国']) {
    const r = ref(ch);
    const written = writeCharacter(r, mulberry32(3));
    const baseline = readerFailures(r, written);
    expect(baseline, `${ch} as written`).toEqual([]);
    for (const [name, transform] of variants) {
      const strokes = [transform(written[0]!, ch), ...written.slice(1)];
      expect(readerFailures(r, strokes), `${ch} with stroke 1 ${name}`).toEqual(baseline);
    }
  }
});

test('natural variation is almost never stopped for arrangement or length order', () => {
  let strokes = 0;
  const failures: string[] = [];
  for (const ch of pool.slice(0, 150)) {
    const r = ref(ch);
    for (const seed of [1, 2]) {
      const written = writeVaried(r, mulberry32(seed), NATURAL_VARIATION);
      const guidedGrades = gradeEveryStroke(r, written, { strictness: 0.5 });
      const free = gradeFree(r, written, { strictness: 0.5 }).grades;
      for (const [mode, grades] of [['guided', guidedGrades], ['free', free]] as const) {
        grades.forEach((g, i) => {
          strokes++;
          const bad = g?.checks.find((c) => (c.check === 'arrangement' || c.check === 'lengthOrder') && c.severity === 'wrong');
          if (bad) failures.push(`${mode} ${ch} s${i + 1} seed ${seed} ${bad.feedback?.text} ${JSON.stringify(bad.detail)}`);
        });
      }
    }
  }
  const rate = failures.length / strokes;
  if (rate > 0.003) console.log(`natural variation: ${failures.length} arrangement/length-order failures in ${strokes} strokes`, failures.slice(0, 30));
  expect(rate).toBeLessThanOrEqual(0.003);
}, 120_000);
