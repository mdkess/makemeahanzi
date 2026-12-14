// Grades one learner stroke against one reference stroke, in the learner's frame.
import { mapStroke } from './frame';
import {
  angleOf, dedupe, dist, frechet, meanAligned, normalizeCurve, pointAt, polylineLength, resample, toDeg, wrapAngle,
} from './geometry';
import { PRIORITY, text, type MessageArgs, type MessageId } from './messages';
import { detectEndHook } from './reference';
import { thresholds } from './strictness';
import type {
  CheckName, CheckResult, Feedback, Frame, GradeOptions, Point, Reference, Severity, StrokeGrade, TimedPoint,
} from './types';

const REVERSED_RATIO = 0.7;
/** Learner strokes are resampled to about this spacing (ref units) before looking for a hook. */
const HOOK_SAMPLE_SPACING = 12;
/** Learners draw smaller hooks than the font does. */
const USER_HOOK_MIN_TAIL = 25;
const EXTRA_HOOK_TURN = 70;
/** A hook also has to end heading the way the reference hook flicks: within this many degrees... */
const HOOK_HEADING_TOL = 50;
/** ...measured over this much of the end of each stroke (reference units). */
const HEADING_SPAN = 25;

/** Direction of travel over the last `span` units of a polyline. */
function finalHeading(p: Point[], span: number): number {
  const total = polylineLength(p);
  return angleOf(pointAt(p, Math.max(0, 1 - span / Math.max(total, 1))), p[p.length - 1]!);
}
const EXTRA_HOOK_MIN_TAIL = 40;

const SEVERITY_RANK: Record<Severity, number> = { ok: 0, close: 1, wrong: 2 };

export const worst = (a: Severity, b: Severity): Severity => (SEVERITY_RANK[a] >= SEVERITY_RANK[b] ? a : b);

export function feedback(id: MessageId, severity: Severity, anchor: Point | null, args: MessageArgs = {}): Feedback {
  return { id, text: text(id, args, severity), severity, anchor };
}

export function result(
  check: CheckName, severity: Severity, score: number, fb: Feedback | null, detail?: Record<string, number>,
): CheckResult {
  return { check, severity, score, feedback: severity === 'ok' ? null : fb, ...(detail ? { detail } : {}) };
}

/** The most severe feedback, ties broken by PRIORITY. */
export function topFeedback(checks: CheckResult[]): Feedback | null {
  let best: Feedback | null = null;
  for (const c of checks) {
    const f = c.feedback;
    if (!f) continue;
    if (!best || SEVERITY_RANK[f.severity] > SEVERITY_RANK[best.severity] ||
        (f.severity === best.severity && PRIORITY.indexOf(f.id) < PRIORITY.indexOf(best.id))) {
      best = f;
    }
  }
  return best;
}

/** Which way the learner should move: the dominant axis of `to - from` (y down). */
function correction(from: Point, to: Point): MessageArgs['dir'] {
  const dx = to.x - from.x, dy = to.y - from.y;
  if (Math.abs(dy) >= Math.abs(dx)) return dy < 0 ? 'higher' : 'lower';
  return dx < 0 ? 'left' : 'right';
}

function grade(value: number, close: number, wrong: number): Severity {
  return value > wrong ? 'wrong' : value > close ? 'close' : 'ok';
}

function positionCheck(
  check: 'start' | 'end', user: Point, ref: Point, anchor: Point, close: number, wrong: number,
): CheckResult {
  const d = dist(user, ref);
  const severity = grade(d, close, wrong);
  return result(check, severity, Math.max(0, 1 - d / wrong),
    feedback(check, severity, anchor, { dir: correction(user, ref) }), { distance: d });
}

export function gradeStroke(
  ref: Reference, refIndex: number, user: TimedPoint[], frame: Frame, frameTrusted: boolean, opts: GradeOptions,
): StrokeGrade {
  const T = thresholds(opts.strictness);
  const r = ref.strokes[refIndex]!;
  const learner = dedupe(user);
  const u: Point[] = dedupe(mapStroke(frame, learner, 'toRef'));
  const first = learner[0] ?? { x: 0, y: 0 };
  const last = learner[learner.length - 1] ?? first;
  const posFactor = frameTrusted ? 1 : T.untrustedPosFactor;
  const checks: CheckResult[] = [];
  const rStart = r.median[0]!, rEnd = r.median[r.median.length - 1]!;

  if (u.length < 2) {
    const p = u[0] ?? { x: 0, y: 0 };
    checks.push(positionCheck('start', p, rStart, first, T.posClose * posFactor, T.posWrong * posFactor));
    checks.push(positionCheck('end', p, rEnd, last, T.posClose * posFactor, T.posWrong * posFactor));
    checks.push(result('length', 'wrong', 0, feedback('tooShort', 'wrong', last), { ratio: 0 }));
    checks.push(result('shape', 'wrong', 0, feedback('tooShort', 'wrong', last)));
    return finish(refIndex, checks);
  }

  // Direction: does the stroke fit better drawn the other way round?
  const fwd = meanAligned(u, r.median), rev = meanAligned([...u].reverse(), r.median);
  const reversed = rev < REVERSED_RATIO * fwd;
  checks.push(result('direction', reversed ? 'wrong' : 'ok', reversed ? 0 : 1,
    feedback('direction', 'wrong', first), { forward: fwd, reversed: rev }));

  checks.push(positionCheck('start', u[0]!, rStart, first, T.posClose * posFactor, T.posWrong * posFactor));
  checks.push(positionCheck('end', u[u.length - 1]!, rEnd, last, T.posClose * posFactor, T.posWrong * posFactor));

  if (frameTrusted) {
    const ratio = polylineLength(u) / r.length;
    const severity: Severity = ratio < T.lenWrong[0] || ratio > T.lenWrong[1] ? 'wrong'
      : ratio < T.lenClose[0] || ratio > T.lenClose[1] ? 'close' : 'ok';
    checks.push(result('length', severity, Math.min(ratio, 1 / ratio),
      feedback(ratio < 1 ? 'tooShort' : 'tooLong', severity, last), { ratio }));
  }

  const a = normalizeCurve(u), b = normalizeCurve(r.median);
  const shapeDist = opts.shapeMetric === 'meanAligned' ? meanAligned(a, b) : frechet(a, b);
  const shapeSeverity = grade(shapeDist, T.shapeClose, T.shapeWrong);
  checks.push(result('shape', shapeSeverity, Math.max(0, 1 - shapeDist / T.shapeWrong),
    feedback('shape', shapeSeverity, mapStroke(frame, [pointAt(u, 0.5)], 'toUser')[0]!), { distance: shapeDist }));

  const spaced = resample(u, Math.max(3, Math.round(polylineLength(u) / HOOK_SAMPLE_SPACING) + 1));
  if (r.endHook) {
    const h = detectEndHook(spaced, T.hookTurnMin, USER_HOOK_MIN_TAIL);
    // Cutting a curved hook's flick leaves a curve that still turns; it no longer ends heading the right way.
    const heading = Math.abs(toDeg(wrapAngle(finalHeading(u, HEADING_SPAN) - finalHeading(r.median, HEADING_SPAN))));
    const ok = h !== null && h.sign === r.endHook.sign && heading <= HOOK_HEADING_TOL;
    checks.push(result('hook', ok ? 'ok' : 'wrong', ok ? 1 : 0, feedback('missedHook', 'wrong', last),
      { turn: h?.turnDeg ?? 0, heading }));
  } else {
    const h = detectEndHook(spaced, EXTRA_HOOK_TURN, USER_HOOK_MIN_TAIL);
    const extra = h !== null && h.tailLength >= EXTRA_HOOK_MIN_TAIL;
    checks.push(result('hook', extra ? 'close' : 'ok', extra ? 0.5 : 1, feedback('extraHook', 'close', last),
      { turn: h?.turnDeg ?? 0 }));
  }
  return finish(refIndex, checks);
}

export function finish(refIndex: number, checks: CheckResult[]): StrokeGrade {
  const severity = checks.reduce<Severity>((s, c) => worst(s, c.severity), 'ok');
  return { refIndex, severity, checks, feedback: topFeedback(checks) };
}
