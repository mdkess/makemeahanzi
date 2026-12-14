// Feedback copy, and which message wins when a stroke has several problems.
import type { Severity } from './types';

export type MessageId =
  | 'direction' | 'wrongStroke' | 'shouldCross' | 'shouldNotCross' | 'shouldStickOut' | 'shouldNotStickOut'
  | 'crossPosition' | 'shouldTouch' | 'missedHook' | 'extraHook' | 'start' | 'end' | 'tooShort' | 'tooLong' | 'shape'
  | 'order' | 'missing' | 'extra' | 'small' | 'large' | 'drift';

export interface MessageArgs {
  n?: number; m?: number; dir?: 'higher' | 'lower' | 'left' | 'right' | 'up' | 'down';
  /** crossPosition: which end the crossing should move toward, and on which stroke. */
  toward?: 'start' | 'end'; on?: 'this' | 'other';
}

/** Earlier wins when two problems are equally severe. */
export const PRIORITY: MessageId[] = [
  'direction', 'wrongStroke', 'shouldCross', 'shouldNotCross', 'shouldStickOut', 'shouldNotStickOut',
  'crossPosition', 'shouldTouch', 'missedHook', 'extraHook', 'start', 'end', 'tooShort', 'tooLong', 'shape',
  'order', 'missing', 'extra', 'small', 'large', 'drift',
];

export function text(id: MessageId, args: MessageArgs = {}, severity: Severity = 'wrong'): string {
  const { n, m, dir, toward, on } = args;
  const bit = severity === 'close' ? 'a bit ' : '';
  switch (id) {
    case 'direction': return 'Wrong direction — start from the other end';
    case 'wrongStroke': return `That looks like stroke ${n} — this one comes first`;
    case 'shouldCross': return `This stroke should cross stroke ${n}`;
    case 'shouldNotCross': return `This stroke shouldn't cross stroke ${n}`;
    case 'shouldStickOut': return `This stroke should stick out past stroke ${n}`;
    case 'shouldNotStickOut': return `This stroke shouldn't stick out past stroke ${n}`;
    case 'crossPosition': return on === 'other'
      ? `Cross stroke ${n} nearer its ${toward}`
      : `Cross stroke ${n} nearer the ${toward} of this stroke`;
    case 'shouldTouch': return `Should touch stroke ${n}`;
    case 'missedHook': return 'Missed the hook';
    case 'extraHook': return 'No hook on this stroke';
    case 'start': return `Start ${bit}${dir}`;
    case 'end': return `End ${bit}${dir}`;
    case 'tooShort': return 'Too short';
    case 'tooLong': return 'Too long';
    case 'shape': return 'Check the shape of this stroke';
    case 'order': return `Strokes ${n} and ${m} are in the wrong order`;
    case 'missing': return `Stroke ${n} is missing`;
    case 'extra': return 'Extra stroke';
    case 'small': return "You're writing small";
    case 'large': return "You're writing large";
    case 'drift': return `Your character is drifting ${dir}`;
  }
}
