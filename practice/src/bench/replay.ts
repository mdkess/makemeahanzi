// Replays a saved attempt (fixture) through the grader, giving per-stroke and whole-character verdicts.
import { gradeFree } from '../grader/free';
import { gradeGuidedStroke, startGuided } from '../grader/guided';
import type { Reference, Severity, StrokeGrade, TimedPoint } from '../grader/types';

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
