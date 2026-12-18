import { feedback, finish } from '../src/grader/checks';
import { endNotes } from '../src/grader/index';
import type { CheckResult, Feedback } from '../src/grader/types';

const closeCheck = (fb: Feedback): CheckResult => ({ check: 'start', role: 'instructor', severity: 'close', score: 0.5, feedback: fb });
const graded = (k: number, fb: Feedback) => finish(k, [closeCheck(fb)]);

test('a character ends with at most two notes, its strokes\' and its own ranked together', () => {
  const shape = feedback('shape', 'close', null), start = feedback('start', 'close', null, { dir: 'up' });
  const small = feedback('small', 'close', null), drift = feedback('drift', 'close', null, { dir: 'left' });
  // Two stroke notes and a size note: the stroke notes, in PRIORITY order.
  expect(endNotes([graded(0, shape), null, graded(1, start)], [small])).toEqual([start, shape]);
  // One stroke note: the size note comes after it, and the drift is left out.
  expect(endNotes([graded(0, shape)], [small, drift])).toEqual([shape, small]);
  expect(endNotes([], [drift, small])).toEqual([small, drift]);
  expect(endNotes([finish(0, [])], [])).toEqual([]);
});

test('a stroke note of severity wrong comes before the character\'s own notes', () => {
  const wrong = feedback('shape', 'wrong', null), small = feedback('small', 'close', null);
  const g = finish(0, [{ check: 'kind', role: 'reader', severity: 'wrong', score: 0, feedback: wrong }]);
  expect(endNotes([g], [small])).toEqual([wrong, small]);
});
