import { prepareReference } from '../src/grader/reference';
import { startGuided, gradeGuidedStroke, hintPath, characterNotes } from '../src/grader/index';
import { mapStroke, uniformFrame } from '../src/grader/frame';
import { closestApproach, pointAt, resample } from '../src/grader/geometry';
import { mulberry32 } from '../src/bench/rng';
import { gradeEveryStroke } from '../src/bench/replay';
import { NATURAL_VARIATION, writeStroke, writeVaried } from '../src/bench/synth';
import type { Point, TimedPoint } from '../src/grader/types';
import { readFileSync } from 'node:fs';
import { acceptStroke } from '../src/grader/guided';
import { loadRaw } from './helpers';

const R = prepareReference(loadRaw('打'));
const timed = (pts: Point[]): TimedPoint[] => pts.map((p, i) => ({ x: p.x, y: p.y, t: i * 8 }));
const exact = (ref: typeof R, i: number) => timed(resample(ref.strokes[i]!.median, 40));
const shift = (pts: TimedPoint[], dx: number, dy: number) => pts.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy }));

test('writing 打 correctly passes every stroke and finishes', () => {
  let state = startGuided(R);
  const rand = mulberry32(5);
  let last;
  for (const s of R.strokes) {
    last = gradeGuidedStroke(state, writeStroke(s.median, rand), {});
    expect(['ok', 'close'], `stroke ${s.index + 1}: ${last.grade.feedback?.text}`).toContain(last.grade.severity);
    state = last.state;
  }
  expect(last!.done).toBe(true);
});

test('扌 written like 干 (vertical starting on the horizontal) is wrong: should stick out', () => {
  let state = startGuided(R);
  state = gradeGuidedStroke(state, exact(R, 0), {}).state;
  const vertical = exact(R, 1);
  const crossing = pointAt(R.strokes[1]!.median, closestApproach(R.strokes[1]!.median, R.strokes[0]!.median).ta);
  const moved = shift(vertical, crossing.x - vertical[0]!.x, crossing.y - vertical[0]!.y);
  const res = gradeGuidedStroke(state, moved, {});
  expect(res.grade.severity).toBe('wrong');
  expect(res.grade.feedback).toMatchObject({ id: 'shouldStickOut', text: 'This stroke should stick out past stroke 1' });
});

test('drawing a later stroke is called out by number', () => {
  let state = startGuided(R);
  state = gradeGuidedStroke(state, exact(R, 0), {}).state;
  const res = gradeGuidedStroke(state, exact(R, 3), {});
  expect(res.grade.severity).toBe('wrong');
  expect(res.grade.feedback?.id).toBe('wrongStroke');
  expect(res.grade.feedback?.text).toContain('stroke 4');
});

test('a gap where 口 touches is at most close', () => {
  const K = prepareReference(loadRaw('口'));
  let state = startGuided(K);
  state = gradeGuidedStroke(state, shift(exact(K, 0), -45, 0), {}).state;
  const res = gradeGuidedStroke(state, exact(K, 1), {});
  expect(res.grade.severity).not.toBe('wrong');
  expect(res.grade.checks.some((c) => c.feedback?.id === 'shouldTouch')).toBe(true);
});

test('the hint appears where the learner is writing, not at the template position', () => {
  const F = uniformFrame(0.5, 0, 0);
  let state = startGuided(R);
  const rand = mulberry32(9);
  for (const i of [0, 1]) {
    const res = gradeGuidedStroke(state, mapStroke(F, writeStroke(R.strokes[i]!.median, rand), 'toUser'), {});
    expect(res.grade.severity, JSON.stringify(res.grade.checks.filter((c) => c.severity !== 'ok'))).not.toBe('wrong');
    state = res.state;
  }
  for (const p of hintPath(state)) {
    expect(p.x).toBeLessThan(560);
    expect(p.y).toBeLessThan(560);
  }
});

test('the hint shows itself after two misses at default strictness', () => {
  let state = startGuided(R);
  const reversed = [...exact(R, 0)].reverse();
  const first = gradeGuidedStroke(state, reversed, {});
  expect(first.showHint).toBe(false);
  const second = gradeGuidedStroke(first.state, reversed, {});
  expect(second.showHint).toBe(true);
});

test('character notes report small and drifting writing', () => {
  const ids = characterNotes(R, uniformFrame(0.5, 0, 0)).map((n) => n.id);
  expect(ids).toContain('small');
  expect(ids).toContain('drift');
});

test('review fix 1: once the frame is trusted, a later stroke the reader would pass is called out by number', () => {
  // 目 and 言: the first two strokes trust the frame, then a later 横 is drawn where the next 横 belongs.
  for (const [ch, drawn] of [['目', 4], ['目', 3], ['言', 3]] as const) {
    const K = prepareReference(loadRaw(ch));
    let state = startGuided(K);
    for (const i of [0, 1]) state = gradeGuidedStroke(state, exact(K, i), {}).state;
    expect(state.frameTrusted, ch).toBe(true);
    const res = gradeGuidedStroke(state, exact(K, drawn), {});
    expect(res.grade.feedback?.id, `${ch}`).toBe('wrongStroke');
    expect(res.grade.feedback?.text, `${ch}`).toContain(`stroke ${drawn + 1}`);
  }
});

/** Every stroke of `ch` exactly as the font has it, scaled about the box centre and moved down by `dy`. */
const placedExact = (ch: string, s: number, dy: number) => {
  const K = prepareReference(loadRaw(ch));
  return { K, strokes: K.strokes.map((_, i) => exact(K, i).map((p) => ({ ...p, x: 512 + (p.x - 512) * s, y: 512 + (p.y - 512) * s + dy }))) };
};

test('final F1: a correct stroke written low or small is not taken for a later stroke while the frame is untrusted', () => {
  for (const [ch, s, dy] of [['三', 0.8, 120], ['三', 0.6, 200], ['王', 0.6, 200], ['丰', 1, 130]] as const) {
    const { K, strokes } = placedExact(ch, s, dy);
    const grades = gradeEveryStroke(K, strokes, { strictness: 0.5 });
    expect(grades.map((g) => (g.severity === 'wrong' ? g.feedback?.text : 'passed')), `${ch} ×${s} ${dy} low`)
      .toEqual(K.strokes.map(() => 'passed'));
  }
});

test('final F1: 号 and 另 written naturally are not stopped as a later stroke at stroke 2', () => {
  // Their short first stroke keeps the frame at the identity until stroke 2 is accepted.
  for (const ch of ['号', '另']) {
    const K = prepareReference(loadRaw(ch));
    const stopped: number[] = [];
    for (let seed = 1; seed <= 60; seed++) {
      const grades = gradeEveryStroke(K, writeVaried(K, mulberry32(seed), NATURAL_VARIATION), { strictness: 0.5 });
      if (grades.some((g) => g.checks.some((c) => c.check === 'wrongStroke' && c.severity === 'wrong'))) stopped.push(seed);
    }
    expect(stopped, ch).toEqual([]);
  }
}, 60_000);

test('final F1: a same-kind swap while the frame is untrusted is stopped on the following stroke, by the arrangement', () => {
  // 三 written bottom stroke first, then the middle one: the bottom stroke reads as a 横, so it passes; the
  // middle one, written second, lies above it where stroke 2 belongs below stroke 1.
  const { K, strokes } = placedExact('三', 1, 0);
  const grades = gradeEveryStroke(K, [strokes[2]!, strokes[1]!], { strictness: 0.5 });
  expect(grades[0]!.severity).not.toBe('wrong');
  expect(grades[1]!.severity).toBe('wrong');
  expect(grades[1]!.checks.find((c) => c.check === 'arrangement' && c.severity === 'wrong')?.feedback?.text)
    .toBe('This stroke should be below stroke 1');
});

test('review fix 2: a crossing moved along the stroke is close, graded wrong', () => {
  let state = startGuided(R);
  state = gradeGuidedStroke(state, exact(R, 0), {}).state;
  const res = gradeGuidedStroke(state, shift(exact(R, 1), 0, -140), {});
  expect(res.grade.severity).toBe('close');
  expect(res.grade.checks.some((c) => c.feedback?.id === 'crossPosition' && c.severity === 'close' && c.graded === 'wrong')).toBe(true);
});

/** Real 铁 stroke 5 attempts, graded after the learner's own strokes 1-4. */
function realTie() {
  const real = JSON.parse(readFileSync(new URL('./real/tie-stroke5.json', import.meta.url), 'utf8'));
  const ref = prepareReference(loadRaw('铁'));
  let state = startGuided(ref);
  for (const pts of real.before) state = acceptStroke(state, pts);
  const grade = (n: number) => gradeGuidedStroke(state, real.attempts.find((a: { attempt: number }) => a.attempt === n).points, { strictness: 0.5 }).grade;
  return grade;
}

test('a crossing in the right place is not blamed on this stroke when the stroke it crosses was drawn long (铁)', () => {
  // Stroke 4 runs 80 units too far right, so the crossing sits at 39% of it instead of 54%: in the same place.
  const g = realTie()(5);
  expect(g.checks.filter((c) => c.check === 'relation').map((c) => c.severity)).not.toContain('wrong');
});

test('a vertical that visibly starts above the stroke it crosses sticks out past it, however long it is (铁)', () => {
  const grade = realTie();
  // Attempt 3 starts 47 units above stroke 4; attempt 4 only 12, which does read as starting on it.
  expect(grade(3).checks.some((c) => c.feedback?.id === 'shouldStickOut')).toBe(false);
  expect(grade(4).checks.some((c) => c.feedback?.id === 'shouldStickOut')).toBe(true);
});
