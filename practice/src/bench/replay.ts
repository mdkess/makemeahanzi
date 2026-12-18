// Replays a saved attempt (fixture) through the grader, giving per-stroke and whole-character verdicts.
import { gradeFree } from '../grader/free';
import { acceptStroke, gradeGuidedStroke, startGuided, type GuidedState } from '../grader/guided';
import type { GradeOptions, Reference, Severity, StrokeGrade, TimedPoint } from '../grader/types';

export interface Replayed { strokes: StrokeGrade[]; character: Severity }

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
    return { strokes: grades, character: grades.some((g) => g.severity === 'wrong') ? 'wrong' : grades.some((g) => g.severity === 'close') ? 'close' : 'ok' };
  }
  const res = gradeFree(ref, strokes, { strictness });
  const grades = res.grades.map((g) => g!);
  const structural = res.orderIssues.length > 0 || res.missing.length > 0 || res.extra.length > 0;
  const character: Severity = structural || grades.some((g) => g.severity === 'wrong') ? 'wrong'
    : grades.some((g) => g.severity === 'close') || res.notes.length > 0 ? 'close' : 'ok';
  return { strokes: grades, character };
}

/**
 * Guided mode, but every stroke is graded as written: a stroke the grader calls wrong is kept anyway, as
 * if the learner had moved on, so the strokes after it are judged against what is really on the page.
 * Wrong strokes are left out of the frame fit. Returns the grades and the final guided state.
 */
export function replayEvery(ref: Reference, strokes: TimedPoint[][], opts: GradeOptions): { grades: StrokeGrade[]; state: GuidedState } {
  let state = startGuided(ref);
  const grades = strokes.slice(0, ref.strokes.length).map((s) => {
    const res = gradeGuidedStroke(state, s, opts);
    state = res.grade.severity === 'wrong' ? acceptStroke(state, s, false) : res.state;
    return res.grade;
  });
  return { grades, state };
}

export const gradeEveryStroke = (ref: Reference, strokes: TimedPoint[][], opts: GradeOptions): StrokeGrade[] =>
  replayEvery(ref, strokes, opts).grades;
