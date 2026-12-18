// Guided mode: the learner writes one expected stroke at a time. Pure functions over an immutable state.
import { checkArrangement } from './arrangement';
import { feedback, finish, gradeStroke, result } from './checks';
import { aspectVerdict, partnersOf } from './confusables';
import { isTap, joinedCheck, joinPoint, splitCheck, withFinding } from './continuity';
import { fitFrame, frameScale, IDENTITY, mapStroke, uniformFrame } from './frame';
import { dedupe, meanAligned } from './geometry';
import { READER } from './reader';
import { checkRelations } from './relationCheck';
import { thresholds } from './strictness';
import type { CheckResult, Frame, GradeOptions, Point, Reference, StrokeGrade, TimedPoint } from './types';

export const INK_HALF_WIDTH = 20;

export interface GuidedState {
  ref: Reference;
  /** The learner's accepted stroke for each reference stroke, in learner coordinates. */
  accepted: (TimedPoint[] | null)[];
  current: number;
  misses: number;
  frame: Frame;
  frameTrusted: boolean;
  /** Accepted strokes left out of the frame fit (kept on the page although the grader called them wrong). */
  outOfFrame: number[];
}

/**
 * `ignored`: the stroke was a tap, not a stroke. Nothing was graded, the state is unchanged, and the grade
 * is ok with no checks. `rewound`: the stroke was stopped for being written before the previous one, and the
 * previous stroke was taken back too: the learner writes it again (`state.current` is its index).
 */
export interface GuidedResult {
  grade: StrokeGrade; state: GuidedState; showHint: boolean; done: boolean; ignored: boolean; rewound: boolean;
}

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
  const fs = frameScale(f);
  const scale = Math.min(Math.max(fs, PROVISIONAL_SCALE[0]), PROVISIONAL_SCALE[1]);
  if (scale === fs) return f;
  // Clamp the scale while keeping the stroke's center where the learner put it.
  const c = { x: only.ref.reduce((s, q) => s + q.x, 0) / only.ref.length, y: only.ref.reduce((s, q) => s + q.y, 0) / only.ref.length };
  return uniformFrame(scale, f.tx + (fs - scale) * c.x, f.ty + (fs - scale) * c.y);
}

export function startGuided(ref: Reference): GuidedState {
  return {
    ref, accepted: ref.strokes.map(() => null), current: 0, misses: 0, frame: IDENTITY, frameTrusted: false, outOfFrame: [],
  };
}

/** Grades the learner's stroke against reference stroke `k`, including how it meets the strokes already drawn. */
export function gradeWithRelations(
  ref: Reference, k: number, stroke: TimedPoint[], userByRef: (Point[] | null)[], frame: Frame,
  frameTrusted: boolean, opts: GradeOptions,
): StrokeGrade {
  const own = gradeStroke(ref, k, stroke, frame, frameTrusted, opts);
  const withMine = userByRef.map((s, i) => (i === k ? stroke : s));
  const scale = frameScale(frame);
  const rel = checkRelations(ref, k, withMine, opts.inkHalfWidth ?? INK_HALF_WIDTH, opts.strictness, scale, frameTrusted);
  return finish(k, [...own.checks, ...rel, ...checkArrangement(ref, k, withMine, scale)]);
}

/**
 * The confusable shape rule (日 tall, 曰 squat), once every stroke is written: `strokes` are all of them,
 * in learner coordinates. Null for a character without one.
 */
export function aspectCheck(ref: Reference, strokes: Point[][]): CheckResult | null {
  const rule = ref.rules?.aspect;
  const v = rule && aspectVerdict(rule, strokes);
  if (!v) return null;
  return result('confusable', 'reader', v.make ? 'wrong' : 'ok', v.make ? 0 : 1,
    v.make && feedback('confusableShape', 'wrong', v.center, { like: partnersOf(ref.character), make: v.make }), { aspect: v.ratio });
}

export function gradeGuidedStroke(state: GuidedState, stroke: TimedPoint[], opts: GradeOptions): GuidedResult {
  const { ref } = state;
  const k = state.current;
  const done = k >= ref.strokes.length;
  if (done || isTap(stroke)) {
    return { grade: finish(k, []), state, showHint: false, done, ignored: !done, rewound: false };
  }
  let grade = gradeWithRelations(ref, k, stroke, state.accepted, state.frame, state.frameTrusted, opts);
  grade = continuity(ref, k, stroke, state.frame, grade);
  // The whole character's shape is judged with its last stroke: a character that gets past it reads.
  if (k === ref.strokes.length - 1) {
    const shape = aspectCheck(ref, [...state.accepted.flatMap((s) => (s ? [s] : [])), stroke]);
    if (shape) grade = finish(k, [...grade.checks, shape]);
  }

  // A stroke written in pieces or run into the next is already explained; it is not a later stroke.
  const continuous = !grade.checks.some((c) => (c.check === 'joined' || c.check === 'split') && c.severity === 'wrong');
  // Until the frame is trusted, where a stroke lies in it means nothing (a correct stroke 1 written low sits
  // where stroke 3 would be), so a stroke the reader passes is not named as a later one. A swap of two strokes
  // of one kind is caught on the stroke after, against the learner's own strokes (arrangement, length order);
  // one of another kind fails the kind check here.
  const passes = !readerFails(grade);
  const swapped = continuous && swappedWithPrevious(state, stroke);
  if (swapped) {
    grade = finish(k, [...grade.checks, {
      check: 'order', role: 'reader', severity: 'wrong', score: 0,
      feedback: feedback('swappedStrokes', 'wrong', stroke[0] ?? null, { n: k, m: k + 1 }), detail: { stroke: k },
    }]);
  }
  const later = !swapped && continuous && (state.frameTrusted || !passes) ? laterStroke(ref, k, stroke, state, opts, passes) : null;
  if (later !== null) {
    grade = finish(k, [...grade.checks, {
      check: 'wrongStroke', role: 'reader', severity: 'wrong', score: 0,
      feedback: feedback('wrongStroke', 'wrong', stroke[0] ?? null, { n: later + 1 }), detail: { stroke: later + 1 },
    }]);
  }

  // Written in the wrong order: both strokes go, and the hint shows the one that comes first.
  if (swapped) return { grade, state: takeBack(state), showHint: true, done: false, ignored: false, rewound: true };
  if (grade.severity === 'wrong') {
    const misses = state.misses + 1;
    return {
      grade, state: { ...state, misses },
      showHint: misses >= thresholds(opts.strictness).autoHintAfter, done: false, ignored: false, rewound: false,
    };
  }

  const next = acceptStroke(state, stroke);
  return { grade, state: next, showHint: false, done: next.current >= ref.strokes.length, ignored: false, rewound: false };
}

/** Mean distance (reference units) of the learner's strokes from the reference strokes `refs`, under a fit of that pairing alone. */
function pairingResidual(ref: Reference, users: Point[][], refs: number[]): number {
  const pairs = users.map((user, i) => ({ ref: ref.strokes[refs[i]!]!.median, user }));
  const f = fitFrame(pairs);
  return pairs.reduce((s, p) => s + meanAligned(mapStroke(f, p.user, 'toRef'), p.ref), 0) / pairs.length;
}

/**
 * Did the learner write stroke k before stroke k - 1 (the stroke accepted as k - 1 is really k, and this one
 * k - 1)? Asked when stroke k - 1 was accepted before the frame was trusted, so nobody asked whether it was a
 * later stroke (strokes 2 and 3; once the frame is trusted, laterStroke asks). The two strokes are fitted to
 * each pairing on their own, so where and how large the learner writes doesn't matter: only their shapes and
 * how they sit against each other. The swapped pairing must fit far better (READER.swapFitRatio) and fit well
 * (READER.swapGoodFit).
 */
function swappedWithPrevious(state: GuidedState, stroke: TimedPoint[]): boolean {
  const { ref } = state;
  const k = state.current;
  const prev = k >= 1 ? state.accepted[k - 1] : null;
  if (!prev) return false;
  const inFrameBefore = state.accepted.slice(0, k - 1).filter((s, i) => s && !state.outOfFrame.includes(i)).length;
  if (inFrameBefore >= FRAME_TRUST_STROKES) return false;
  const right = pairingResidual(ref, [prev, stroke], [k - 1, k]);
  const swapped = pairingResidual(ref, [prev, stroke], [k, k - 1]);
  return swapped < READER.swapFitRatio * right && swapped < READER.swapGoodFit;
}

/** Takes back the stroke accepted last: the learner writes it again. The frame is refitted as it was before it. */
function takeBack(state: GuidedState): GuidedState {
  const { ref } = state;
  const k = state.current - 1;
  const accepted = state.accepted.map((s, i) => (i >= k ? null : s));
  const outOfFrame = state.outOfFrame.filter((i) => i < k);
  const pairs = accepted.flatMap((s, i) => (s && !outOfFrame.includes(i) ? [{ ref: ref.strokes[i]!.median, user: s }] : []));
  return {
    ...state, accepted, outOfFrame, current: k, misses: 0, frame: estimateFrame(ref, pairs, IDENTITY),
    frameTrusted: pairs.length >= FRAME_TRUST_STROKES,
  };
}

/**
 * The rule of continuous strokes, for stroke k: first, did the learner run strokes k and k + 1 together?
 * If not, and the stroke is the wrong kind, is it only the first piece of stroke k? Either finding
 * replaces the kind failure, which it explains.
 */
function continuity(ref: Reference, k: number, stroke: TimedPoint[], frame: Frame, grade: StrokeGrade): StrokeGrade {
  const inRef = dedupe(mapStroke(frame, stroke, 'toRef'));
  const joined = joinedCheck(ref, k, inRef);
  if (joined) return withFinding(grade, placed(joined, joinPoint(ref, k, stroke)));
  if (!grade.checks.some((c) => c.check === 'kind' && c.severity === 'wrong')) return grade;
  const split = splitCheck(ref.strokes[k]!, inRef);
  // A piece is pointed at where the pen came up.
  return split ? withFinding(grade, placed(split, stroke[stroke.length - 1]!)) : grade;
}

const placed = (c: CheckResult, at: Point): CheckResult =>
  ({ ...c, feedback: c.feedback && { ...c.feedback, anchor: { x: at.x, y: at.y } } });

/**
 * Takes `stroke` as the learner's current stroke and moves on, refitting the frame. With `useForFrame`
 * false the stroke stays on the page (later strokes are judged against it) but doesn't move the frame:
 * for a stroke the grader called wrong, whose position says little about where the learner is writing.
 */
export function acceptStroke(state: GuidedState, stroke: TimedPoint[], useForFrame = true): GuidedState {
  const { ref } = state;
  const k = state.current;
  const accepted = state.accepted.map((s, i) => (i === k ? stroke : s));
  const outOfFrame = useForFrame ? state.outOfFrame : [...state.outOfFrame, k];
  const pairs = accepted.flatMap((s, i) => (s && !outOfFrame.includes(i) ? [{ ref: ref.strokes[i]!.median, user: s }] : []));
  return {
    ...state, accepted, outOfFrame, current: k + 1, misses: 0, frame: estimateFrame(ref, pairs, state.frame),
    frameTrusted: pairs.length >= FRAME_TRUST_STROKES,
  };
}

/** A later stroke must fit this much better than the expected one before a stroke the reader passed is called out. */
const CLOSE_SWAP_MARGIN = 0.5;

/** Does a reader check fail? Only the reader stops a stroke. */
export const readerFails = (g: StrokeGrade): boolean => g.checks.some((c) => c.role === 'reader' && c.severity === 'wrong');

/**
 * Did the learner draw a later stroke instead of stroke k? For a stroke the reader already stops, any
 * later stroke that fits better and that the reader would pass counts. For one the reader passes, the
 * later stroke must fit at least twice as well, so ordinary sloppiness isn't called out. Only the reader's
 * verdicts are used, so the strictness dial doesn't change what is called a wrong stroke.
 */
function laterStroke(
  ref: Reference, k: number, stroke: TimedPoint[], state: GuidedState, opts: GradeOptions, onlyIfClearlyBetter: boolean,
): number | null {
  const inRef = mapStroke(state.frame, stroke, 'toRef');
  const own = meanAligned(inRef, ref.strokes[k]!.median);
  let best: { j: number; d: number } | null = null;
  for (let j = k + 1; j < ref.strokes.length; j++) {
    const d = meanAligned(inRef, ref.strokes[j]!.median);
    const better = onlyIfClearlyBetter ? d < CLOSE_SWAP_MARGIN * own : d < own;
    if (!better || (best && d >= best.d)) continue;
    if (!readerFails(gradeStroke(ref, j, stroke, state.frame, state.frameTrusted, opts))) best = { j, d };
  }
  return best?.j ?? null;
}

/** The expected stroke's median, placed where it belongs in the learner's own writing. */
export function hintPath(state: GuidedState): Point[] {
  const s = state.ref.strokes[state.current];
  return s ? mapStroke(state.frame, s.median, 'toUser') : [];
}
