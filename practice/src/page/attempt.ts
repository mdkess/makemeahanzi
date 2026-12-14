// Saved attempts: the learner's strokes plus (optionally corrected) labels. Same shape as test fixtures.
import type { MessageId, Severity, TimedPoint } from '../grader/index';

export interface AttemptFile {
  character: string;
  mode: 'guided' | 'free';
  strictness: number;
  strokes: TimedPoint[][];
  expected?: { strokes: { severity: Severity; messageId?: MessageId }[]; character?: Severity };
}

export function downloadAttempt(attempt: AttemptFile): void {
  const blob = new Blob([JSON.stringify(attempt, null, 1)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  a.href = url;
  a.download = `attempt-${attempt.character.codePointAt(0)}-${attempt.mode}-${stamp}.json`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
