// End-of-character notes about size and placement (never shown per stroke).
import { feedback } from './checks';
import { frameScale, toUser } from './frame';
import { bbox } from './geometry';
import type { Feedback, Frame, Reference } from './types';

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
