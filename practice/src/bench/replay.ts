// Replays a saved attempt (fixture) through the grader, giving per-stroke and whole-character verdicts.
import { finish } from '../grader/checks';
import { gradeFree } from '../grader/free';
import { acceptStroke, gradeGuidedStroke, readerFails, startGuided, type GuidedState } from '../grader/guided';
import type { GradeOptions, Reference, Severity, StrokeGrade, TimedPoint } from '../grader/types';

export interface Replayed { strokes: StrokeGrade[]; character: Severity }

/** Close when the instructor found anything: a stroke graded close (instructor checks never go further). */
const anyFinding = (grades: StrokeGrade[]) => grades.some((g) => g.checks.some((c) => c.severity === 'close'));

/**
 * The character's verdict: wrong when the reader stops it (a failing reader check in guided mode, or the
 * reader's verdict in free mode), else close when the instructor has a finding or a note, else ok.
 */
export function replayAttempt(ref: Reference, mode: 'guided' | 'free', strokes: TimedPoint[][], strictness: number): Replayed {
  if (mode === 'guided') {
    let state = startGuided(ref);
    const grades: StrokeGrade[] = [];
    for (const s of strokes) {
      const res = gradeGuidedStroke(state, s, { strictness });
      grades.push(res.grade);
      state = res.state;
    }
    // An attempt may stop early (fixtures often end at the mistake); the verdict comes from the strokes written.
    return { strokes: grades, character: grades.some(readerFails) ? 'wrong' : anyFinding(grades) ? 'close' : 'ok' };
  }
  const res = gradeFree(ref, strokes, { strictness });
  // A tap is ignored: like guided mode's, its grade is ok with no checks.
  const grades = res.grades.map((g) => g ?? finish(-1, []));
  const character: Severity = !res.reader.reads ? 'wrong' : anyFinding(grades) || res.notes.length > 0 ? 'close' : 'ok';
  return { strokes: grades, character };
}

/**
 * Guided mode, but every stroke is graded as written: a stroke the grader calls wrong is kept anyway, as
 * if the learner had moved on, so the strokes after it are judged against what is really on the page.
 * Wrong strokes are left out of the frame fit. Returns the grades and the final guided state.
 */
export function replayEvery(ref: Reference, strokes: TimedPoint[][], opts: GradeOptions): { grades: StrokeGrade[]; state: GuidedState } {
  let state = startGuided(ref);
  const grades: StrokeGrade[] = [];
  // Until every reference stroke is on the page; a tap is ignored and leaves the state as it was.
  for (const s of strokes) {
    if (state.current >= ref.strokes.length) break;
    const res = gradeGuidedStroke(state, s, opts);
    state = res.grade.severity === 'wrong' ? acceptStroke(state, s, false) : res.state;
    grades.push(res.grade);
  }
  return { grades, state };
}

export const gradeEveryStroke = (ref: Reference, strokes: TimedPoint[][], opts: GradeOptions): StrokeGrade[] =>
  replayEvery(ref, strokes, opts).grades;
