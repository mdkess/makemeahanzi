// Guided mode: the learner writes one expected stroke at a time. Pure functions over an immutable state.
import { feedback, finish, gradeStroke } from './checks';
import { fitFrame, IDENTITY, mapStroke } from './frame';
import { meanAligned } from './geometry';
import { checkRelations } from './relationCheck';
import { thresholds } from './strictness';
import type { Frame, GradeOptions, Point, Reference, StrokeGrade, TimedPoint } from './types';

export const INK_HALF_WIDTH = 20;

export interface GuidedState {
  ref: Reference;
  /** The learner's accepted stroke for each reference stroke, in learner coordinates. */
  accepted: (TimedPoint[] | null)[];
  current: number;
  misses: number;
  frame: Frame;
  frameTrusted: boolean;
}

export interface GuidedResult { grade: StrokeGrade; state: GuidedState; showHint: boolean; done: boolean }

const FRAME_TRUST_STROKES = 2;
/** A single stroke this long (reference units) is enough for a provisional frame. */
const PROVISIONAL_MIN_LENGTH = 250;
const PROVISIONAL_SCALE: [number, number] = [0.3, 2];

/**
 * Fits the learner's frame to the strokes accepted so far. With two or more it is trusted. With one long
 * stroke it is provisional (so writing small isn't mistaken for misplacing the second stroke), and its
 * scale is clamped. With nothing usable, the previous frame stands.
 */
function estimateFrame(ref: Reference, pairs: { ref: Point[]; user: Point[] }[], previous: Frame): Frame {
  if (pairs.length >= FRAME_TRUST_STROKES) return fitFrame(pairs);
  const only = pairs[0];
  if (!only || ref.strokes.find((s) => s.median === only.ref)!.length < PROVISIONAL_MIN_LENGTH) return previous;
  const f = fitFrame(pairs);
  const scale = Math.min(Math.max(f.scale, PROVISIONAL_SCALE[0]), PROVISIONAL_SCALE[1]);
  if (scale === f.scale) return f;
  // Clamp the scale while keeping the stroke's center where the learner put it.
  const c = { x: only.ref.reduce((s, q) => s + q.x, 0) / only.ref.length, y: only.ref.reduce((s, q) => s + q.y, 0) / only.ref.length };
  return { scale, tx: f.tx + (f.scale - scale) * c.x, ty: f.ty + (f.scale - scale) * c.y };
}

export function startGuided(ref: Reference): GuidedState {
  return {
    ref, accepted: ref.strokes.map(() => null), current: 0, misses: 0, frame: IDENTITY, frameTrusted: false,
  };
}

/** Grades the learner's stroke against reference stroke `k`, including how it meets the strokes already drawn. */
export function gradeWithRelations(
  ref: Reference, k: number, stroke: TimedPoint[], userByRef: (Point[] | null)[], frame: Frame,
  frameTrusted: boolean, opts: GradeOptions,
): StrokeGrade {
  const own = gradeStroke(ref, k, stroke, frame, frameTrusted, opts);
  const withMine = userByRef.map((s, i) => (i === k ? stroke : s));
  const rel = checkRelations(ref, k, withMine, opts.inkHalfWidth ?? INK_HALF_WIDTH);
  return finish(k, [...own.checks, ...rel]);
}

export function gradeGuidedStroke(state: GuidedState, stroke: TimedPoint[], opts: GradeOptions): GuidedResult {
  const { ref } = state;
  const k = state.current;
  if (k >= ref.strokes.length) {
    return { grade: finish(k, []), state, showHint: false, done: true };
  }
  let grade = gradeWithRelations(ref, k, stroke, state.accepted, state.frame, state.frameTrusted, opts);

  if (grade.severity === 'wrong') {
    // Did the learner draw a later stroke instead? Only when this one is already wrong, to stay forgiving.
    const inRef = mapStroke(state.frame, stroke, 'toRef');
    const own = meanAligned(inRef, ref.strokes[k]!.median);
    let best: { j: number; d: number } | null = null;
    for (let j = k + 1; j < ref.strokes.length; j++) {
      const d = meanAligned(inRef, ref.strokes[j]!.median);
      if (d < own && (!best || d < best.d) &&
          gradeStroke(ref, j, stroke, state.frame, state.frameTrusted, opts).severity !== 'wrong') {
        best = { j, d };
      }
    }
    if (best) {
      const anchor = stroke[0] ?? null;
      grade = finish(k, [...grade.checks, {
        check: 'wrongStroke', severity: 'wrong', score: 0,
        feedback: feedback('wrongStroke', 'wrong', anchor, { n: best.j + 1 }), detail: { stroke: best.j + 1 },
      }]);
    }
    const misses = state.misses + 1;
    return {
      grade, state: { ...state, misses },
      showHint: misses >= thresholds(opts.strictness).autoHintAfter, done: false,
    };
  }

  const accepted = state.accepted.map((s, i) => (i === k ? stroke : s));
  const pairs = accepted.flatMap((s, i) => (s ? [{ ref: ref.strokes[i]!.median, user: s }] : []));
  const trusted = pairs.length >= FRAME_TRUST_STROKES;
  const next: GuidedState = {
    ...state, accepted, current: k + 1, misses: 0, frame: estimateFrame(ref, pairs, state.frame), frameTrusted: trusted,
  };
  return { grade, state: next, showHint: false, done: next.current >= ref.strokes.length };
}

/** The expected stroke's median, placed where it belongs in the learner's own writing. */
export function hintPath(state: GuidedState): Point[] {
  const s = state.ref.strokes[state.current];
  return s ? mapStroke(state.frame, s.median, 'toUser') : [];
}
