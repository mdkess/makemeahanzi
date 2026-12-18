// End-of-character notes: size and placement (never shown per stroke), and which notes end a character.
import { feedback } from './checks';
import { frameScale, toUser } from './frame';
import { bbox } from './geometry';
import { PRIORITY } from './messages';
import type { Feedback, Frame, Reference, StrokeGrade } from './types';

/** The most notes that end a character, in either mode. */
export const MAX_END_NOTES = 2;

/**
 * The notes that end a character, in both modes: each stroke's note (its grade's feedback) and the
 * character's own (size, drift), ranked together, wrong before close and then by PRIORITY (the character's
 * own come last in it, after every instructor message), and at most MAX_END_NOTES of them. The notes returned
 * are the grades' own objects, so a page can tell which strokes they came from.
 */
export function endNotes(grades: (StrokeGrade | null)[], character: Feedback[]): Feedback[] {
  const notes = [...grades.flatMap((g) => (g?.feedback ? [g.feedback] : [])), ...character];
  const rank = (f: Feedback) => (f.severity === 'wrong' ? 0 : 1) * 100 + PRIORITY.indexOf(f.id);
  return notes.sort((a, b) => rank(a) - rank(b)).slice(0, MAX_END_NOTES);
}

const SMALL_SCALE = 0.65;
const LARGE_SCALE = 1.15;
/** 15% of the 1024-unit box. */
const DRIFT_LIMIT = 154;

export function characterNotes(ref: Reference, frame: Frame): Feedback[] {
  const notes: Feedback[] = [];
  if (frameScale(frame) < SMALL_SCALE) notes.push(feedback('small', 'close', null));
  if (frameScale(frame) > LARGE_SCALE) notes.push(feedback('large', 'close', null));
  const b = bbox(ref.strokes.flatMap((s) => s.median));
  const center = { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
  const placed = toUser(frame, center);
  const dx = placed.x - center.x, dy = placed.y - center.y;
  if (Math.hypot(dx, dy) > DRIFT_LIMIT) {
    const dir = Math.abs(dx) >= Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'up' : 'down');
    notes.push(feedback('drift', 'close', null, { dir }));
  }
  return notes;
}
