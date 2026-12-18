// Shared grader types. All points are in box units: a 1024 x 1024 square, origin top-left, y down.
import type { ReaderRules } from './confusables';
import type { MessageId } from './messages';

export type { MessageId };

export interface Point { x: number; y: number }
export interface TimedPoint extends Point { t: number }

/** One line of graphics.txt, unchanged (font coordinates, y up, top at 900). */
export interface RawCharacter {
  character: string; strokes: string[]; medians: [number, number][][];
  /** One cnchar-order stroke letter per stroke (尺 is "cjsl": 横折 横 撇 捺), when known. */
  strokeTypes?: string;
}

export type Severity = 'ok' | 'close' | 'wrong';

export type RelationKind = 'cross' | 'tee' | 'touch';
/** For 'tee', `a` is the stroke whose END lies on `b`. ta/tb are fractions of length along each stroke. */
export interface Relation { a: number; b: number; kind: RelationKind; ta: number; tb: number }

/** A real hook at the end of a stroke: how sharply it turns, which way (+1/-1), and how long the tail after the turn is. */
export interface EndHook { turnDeg: number; sign: 1 | -1; tailLength: number }

export interface RefStroke {
  index: number; median: Point[]; length: number;
  /** The hook the learner must draw, or null when the stroke has none to check. */
  endHook: EndHook | null;
  /** The stroke may or may not end in a hook: no note either way. */
  hookOptional: boolean;
  /** Where the stroke turns a corner (arc-length fractions, in order); its parts are graded one by one. */
  corners: number[];
  /** The cnchar-order stroke letter (尺's first stroke is "c", 横折), when the data has stroke types. */
  type?: string;
}

export interface Reference {
  character: string; outlines: string[]; strokes: RefStroke[]; relations: Relation[];
  /** What the reader checks beyond its general checks, for a character with confusable partners. */
  rules?: ReaderRules;
}

/** Maps reference to learner: learner = [a b; c d] * ref + (tx, ty). */
export interface Frame { a: number; b: number; c: number; d: number; tx: number; ty: number }

export type CheckName =
  | 'direction' | 'wrongStroke' | 'relation' | 'hook' | 'start' | 'end' | 'length' | 'shape'
  | 'kind' | 'arrangement' | 'lengthOrder' | 'split' | 'joined' | 'confusable' | 'order';

/**
 * Who judges a check. The reader asks whether the character still reads and was written by the rules of
 * writing: only its checks can stop a stroke. The instructor judges style: its findings are at most close.
 */
export type CheckRole = 'reader' | 'instructor';

/** anchor is in learner box units. */
export interface Feedback { id: MessageId; text: string; severity: Severity; anchor: Point | null }

export interface CheckResult {
  check: CheckName; role: CheckRole; score: number; severity: Severity; feedback: Feedback | null;
  /** Instructor checks only: the severity their thresholds gave, before it was capped at close. */
  graded?: Severity;
  detail?: Record<string, number>;
}

export interface StrokeGrade { refIndex: number; severity: Severity; checks: CheckResult[]; feedback: Feedback | null }

export interface GradeOptions { strictness?: number; inkHalfWidth?: number }
