// The learner's own logged attempts, replayed: what the reader let through, and what it still stops.
import { readFileSync } from 'node:fs';
import { acceptStroke, gradeGuidedStroke, startGuided } from '../src/grader/guided';
import { prepareReference } from '../src/grader/reference';
import type { StrokeGrade, TimedPoint } from '../src/grader/types';
import { loadRaw } from './helpers';

interface Real { character: string; before?: TimedPoint[][]; attempts: { attempt: number; points: TimedPoint[] }[] }
const load = (name: string): Real => JSON.parse(readFileSync(new URL(`./real/${name}.json`, import.meta.url), 'utf8'));

/** Grades attempt `n`, after the learner's own accepted strokes (if any). */
function grade(file: string, n: number): StrokeGrade {
  const real = load(file);
  let state = startGuided(prepareReference(loadRaw(real.character)));
  for (const pts of real.before ?? []) state = acceptStroke(state, pts);
  return gradeGuidedStroke(state, real.attempts.find((a) => a.attempt === n)!.points, { strictness: 0.5 }).grade;
}
const readerFailures = (g: StrokeGrade) => g.checks.filter((c) => c.role === 'reader' && c.severity === 'wrong');

describe('real attempts the reader should pass', () => {
  for (const [file, n] of [['chi-stroke1', 1], ['chi-stroke1', 3], ['tie-stroke5', 1], ['tie-stroke5', 2], ['tie-stroke5', 3], ['tie-stroke5', 5]] as const) {
    test(`${file} attempt ${n}`, () => {
      expect(readerFailures(grade(file, n)).map((c) => c.feedback?.id ?? c.check)).toEqual([]);
    });
  }
});

describe('real attempts the reader should stop', () => {
  test('tie-stroke5 attempt 4 starts 12 units above stroke 4 and still sticks out', () => {
    const g = grade('tie-stroke5', 4);
    expect(g.checks.some((c) => c.feedback?.id === 'shouldStickOut' && c.severity === 'wrong')).toBe(true);
  });
});
