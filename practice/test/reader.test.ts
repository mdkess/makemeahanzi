import { readFileSync } from 'node:fs';
import { gradeStroke } from '../src/grader/checks';
import { IDENTITY } from '../src/grader/frame';
import { resample } from '../src/grader/geometry';
import { prepareReference } from '../src/grader/reference';
import type { Reference, TimedPoint } from '../src/grader/types';
import { gradeEveryStroke } from '../src/bench/replay';
import { mulberry32 } from '../src/bench/rng';
import {
  addCrossing, crossToTee, dropHook, NATURAL_VARIATION, removeCrossing, reverseStroke, writeStroke, writeVaried,
  wrongStrokeMistake, type Mistake,
} from '../src/bench/synth';
import { gradeFree } from '../src/grader/free';
import { loadRaw, prefix, timed } from './helpers';

const pool: string[] = JSON.parse(readFileSync('public/data/pool.json', 'utf8'));
const refs = new Map<string, Reference>();
const ref = (ch: string) => {
  if (!refs.has(ch)) refs.set(ch, prepareReference(loadRaw(ch)));
  return refs.get(ch)!;
};
const exact = (r: Reference, i: number) => timed(resample(r.strokes[i]!.median, 40));
const shift = (pts: TimedPoint[], dx: number, dy: number) => pts.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy }));

test('a stroke 160 units from where it belongs is accepted with a note, not stopped', () => {
  const r = ref('打');
  const g = gradeStroke(r, 0, shift(exact(r, 0), 0, 160), IDENTITY, true, {});
  expect(g.severity).toBe('close');
  const start = g.checks.find((c) => c.check === 'start')!;
  expect(start.role).toBe('instructor');
  expect(start.severity).toBe('close');
  expect(start.graded).toBe('wrong');
});

test('a stroke of the wrong kind is stopped', () => {
  const r = ref('口');
  const m = r.strokes[1]!.median;
  const g = gradeStroke(r, 1, timed(resample([m[0]!, m[m.length - 1]!], 40)), IDENTITY, true, {});
  expect(g.severity).toBe('wrong');
  expect(g.checks.find((c) => c.check === 'kind')).toMatchObject({ role: 'reader', severity: 'wrong' });
  expect(g.feedback?.text).toBe('This should be a 横折');
});

test('a missed hook stops the stroke at every strictness', () => {
  const r = ref('小');
  const cut = timed(prefix(r.strokes[0]!.median, 0.8));
  for (const strictness of [0, 1]) {
    const g = gradeStroke(r, 0, cut, IDENTITY, true, { strictness });
    expect(g.severity, `strictness ${strictness}`).toBe('wrong');
    expect(g.checks.some((c) => c.feedback?.id === 'missedHook' && c.severity === 'wrong'), `strictness ${strictness}`).toBe(true);
  }
});

test('stroke kind is judged by shape where the data has no stroke types', () => {
  const { strokeTypes: _, ...raw } = loadRaw('尺');
  const r = prepareReference(raw);
  expect(r.strokes[0]!.type).toBeUndefined();
  const m = r.strokes[0]!.median;
  const g = gradeStroke(r, 0, timed(resample([m[0]!, m[m.length - 1]!], 40)), IDENTITY, true, {});
  expect(g.severity).toBe('wrong');
  expect(g.feedback?.text).toBe('This is a different kind of stroke');
});

test('strictness does not move the reader', () => {
  const makers: [string, (r: Reference, rand: () => number) => Mistake | null][] = [
    ['reverse', (r, rand) => reverseStroke(r, Math.floor(rand() * r.strokes.length), rand)],
    ['dropHook', dropHook], ['crossToTee', crossToTee], ['wrongStroke', wrongStrokeMistake],
    ['addCrossing', addCrossing], ['removeCrossing', removeCrossing],
  ];
  const wrongTargets = (strictness: number) => {
    const out: string[] = [];
    pool.slice(0, 100).forEach((ch, c) => {
      const r = ref(ch);
      makers.forEach(([name, make], k) => {
        const m = make(r, mulberry32(1000 * c + k));
        if (!m) return;
        const grades = gradeEveryStroke(r, m.strokes.slice(0, m.target + 1), { strictness });
        if (grades[m.target]!.severity === 'wrong') out.push(`${ch} ${name} s${m.target + 1}`);
      });
    });
    return out;
  };
  const lenient = wrongTargets(0);
  expect(lenient.length).toBeGreaterThan(250);
  expect(wrongTargets(1)).toEqual(lenient);
}, 120_000);

test('natural variation is almost never stopped for stroke kind', () => {
  let strokes = 0;
  const failures: string[] = [];
  for (const ch of pool.slice(0, 150)) {
    const r = ref(ch);
    for (const seed of [1, 2]) {
      const written = writeVaried(r, mulberry32(seed), NATURAL_VARIATION);
      const guided = gradeEveryStroke(r, written, { strictness: 0.5 });
      const free = gradeFree(r, written, { strictness: 0.5 }).grades;
      for (const [mode, grades] of [['guided', guided], ['free', free]] as const) {
        grades.forEach((g, i) => {
          strokes++;
          const kind = g?.checks.find((c) => c.check === 'kind');
          if (kind?.severity === 'wrong') failures.push(`${mode} ${ch} s${i + 1} seed ${seed} ${JSON.stringify(kind.detail)}`);
        });
      }
    }
  }
  console.log(`natural variation: ${failures.length} kind failures in ${strokes} strokes (${(100 * failures.length / strokes).toFixed(2)}%)`,
    failures.slice(0, 20));
  expect(failures.length / strokes).toBeLessThanOrEqual(0.003);
}, 120_000);

/** Stroke types a reader may take for one another: drawing one for the other is not a different kind. */
const LOOK_ALIKE = [['s', 'f'], ['k', 'l', 'd'], ['j', 'i'], ['f', 'g'], ['f', 'h']];
const lookAlike = (a: string, b: string) => LOOK_ALIKE.some((g) => g.includes(a) && g.includes(b));

test('a stroke of a different kind drawn in its place is stopped', () => {
  let pairs = 0;
  const missed: Record<string, number> = {};
  for (const ch of pool.slice(0, 150)) {
    const r = ref(ch);
    const types = loadRaw(ch).strokeTypes;
    if (!types) continue;
    r.strokes.forEach((target, i) => {
      r.strokes.forEach((drawn, j) => {
        const a = types[i]!, b = types[j]!;
        if (i === j || a === b || lookAlike(a, b)) return;
        pairs++;
        const u = writeStroke(drawn.median, mulberry32(100 * i + j), { wobble: 5 });
        const g = gradeStroke(r, i, u, IDENTITY, true, { strictness: 0.5 });
        if (!g.checks.some((c) => c.role === 'reader' && c.severity === 'wrong')) {
          missed[`${b} as ${a}`] = (missed[`${b} as ${a}`] ?? 0) + 1;
        }
      });
    });
  }
  const misses = Object.values(missed).reduce((s, n) => s + n, 0);
  console.log(`substitutions: ${pairs - misses} of ${pairs} stopped (${(100 * (pairs - misses) / pairs).toFixed(1)}%)`,
    Object.entries(missed).sort((x, y) => y[1] - x[1]).slice(0, 15));
  expect((pairs - misses) / pairs).toBeGreaterThanOrEqual(0.9);
}, 120_000);
