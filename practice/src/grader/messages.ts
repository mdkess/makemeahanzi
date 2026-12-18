// Feedback copy, and which message wins when a stroke has several problems.
import type { Severity } from './types';

export type MessageId =
  | 'direction' | 'wrongStroke' | 'shouldCross' | 'shouldNotCross' | 'shouldStickOut' | 'shouldNotStickOut'
  | 'crossPosition' | 'shouldTouch' | 'missedHook' | 'extraHook' | 'start' | 'end' | 'tooShort' | 'tooLong' | 'shape'
  | 'order' | 'missing' | 'extra' | 'small' | 'large' | 'drift'
  | 'strokeKind' | 'arrangement' | 'lengthOrder' | 'splitStroke' | 'joinedStrokes' | 'teeEnd' | 'shouldNotTouch'
  | 'confusableShape' | 'swappedStrokes';

export interface MessageArgs {
  n?: number; m?: number; dir?: 'higher' | 'lower' | 'left' | 'right' | 'up' | 'down';
  /** crossPosition: which end the crossing should move toward, and on which stroke. */
  toward?: 'start' | 'end'; on?: 'this' | 'other';
  /** strokeKind: the stroke's name (横折), when its type is known. */
  name?: string;
  /** arrangement: where this stroke belongs relative to stroke n. */
  side?: 'above' | 'below' | 'left of' | 'right of';
  /** lengthOrder: how this stroke's length should compare with stroke n's. */
  rel?: 'longer' | 'shorter';
  /** confusableShape: the character the writing looks like, and which way to change its shape. */
  like?: string; make?: 'taller' | 'wider';
}

/** Earlier wins when two problems are equally severe. Every reader message comes before every instructor one. */
export const PRIORITY: MessageId[] = [
  // The reader's.
  'direction', 'wrongStroke', 'swappedStrokes', 'joinedStrokes', 'splitStroke', 'strokeKind',
  'shouldCross', 'shouldNotCross', 'shouldStickOut', 'shouldNotStickOut', 'teeEnd', 'shouldNotTouch', 'missedHook',
  'arrangement', 'lengthOrder', 'confusableShape', 'order', 'missing', 'extra',
  // The instructor's.
  'crossPosition', 'shouldTouch', 'extraHook', 'start', 'end', 'tooShort', 'tooLong', 'shape',
  // End-of-character notes.
  'small', 'large', 'drift',
];

export function text(id: MessageId, args: MessageArgs = {}, severity: Severity = 'wrong'): string {
  const { n, m, dir, toward, on, name, side, rel, like, make } = args;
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
    case 'swappedStrokes': return `Strokes ${n} and ${m} are in the wrong order: write stroke ${n} first`;
    case 'missing': return `Stroke ${n} is missing`;
    case 'extra': return 'Extra stroke';
    case 'small': return "You're writing small";
    case 'large': return "You're writing large";
    case 'drift': return `Your character is drifting ${dir}`;
    case 'strokeKind': return name ? `This should be a ${name}` : 'This is a different kind of stroke';
    case 'arrangement': return `This stroke should be ${side} stroke ${n}`;
    case 'lengthOrder': return `This stroke should be ${rel} than stroke ${n}`;
    case 'splitStroke': return 'Write this as one stroke';
    case 'joinedStrokes': return `These are two strokes — lift the pen after stroke ${n}`;
    case 'teeEnd': return on === 'other' ? `Stroke ${n} should end on this stroke` : `This stroke should end on stroke ${n}`;
    case 'shouldNotTouch': return `This stroke should stay clear of stroke ${n}`;
    case 'confusableShape': return `This looks like ${like}: make it ${make}`;
  }
}
