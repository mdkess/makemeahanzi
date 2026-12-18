// Grades one learner stroke against one reference stroke, in the learner's frame.
import { mapStroke } from './frame';
import {
  angleOf, dedupe, dist, meanAligned, pointAt, polylineLength, resample, toDeg, wrapAngle,
} from './geometry';
import { PRIORITY, text, type MessageArgs, type MessageId } from './messages';
import { detectEndHook } from './reference';
import { kindCheck, READER } from './reader';
import { compareParts } from './shape';
import { thresholds, type Thresholds } from './strictness';
import type {
  CheckName, CheckResult, CheckRole, Feedback, Frame, GradeOptions, Point, Reference, RefStroke, Severity, StrokeGrade,
  TimedPoint,
} from './types';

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
/** The last part of a hooked stroke (a 提 or 钩 flick) is quick, and writers angle it more freely. */
const FLICK_ANGLE_FACTOR = 1.5;
/** A reference part shorter than this (box units) is too short for its direction to be judged. */
const PART_MIN_FOR_ANGLE = 40;

/**
 * Judges the stroke's shape part by part: each part's direction, its bend, and (for a stroke with corners)
 * its share of the stroke. The verdict is the worst part's; the note points at that part.
 */
function shapeCheck(r: RefStroke, u: Point[], frame: Frame, T: Thresholds): CheckResult {
  const parts = compareParts(u, r.median, r.corners);
  const flickable = (i: number) => i === parts.length - 1 && parts.length > 1 && (r.endHook !== null || r.hookOptional);
  let worstSeverity: Severity = 'ok', worstScore = 1, worstPart = 0;
  parts.forEach((p, i) => {
    const f = flickable(i) ? FLICK_ANGLE_FACTOR : 1;
    const ratio = Math.max(p.proportion, 1 / Math.max(p.proportion, 1e-6));
    const scores: [number, Severity][] = [[1 - p.bend / T.bendWrong, grade(p.bend, T.bendClose, T.bendWrong)]];
    if (p.refLength >= PART_MIN_FOR_ANGLE) scores.push([1 - p.angle / (f * T.angleWrong), grade(p.angle, f * T.angleClose, f * T.angleWrong)]);
    if (parts.length > 1) scores.push([1 - Math.log(ratio) / Math.log(T.proportionWrong), grade(ratio, T.proportionClose, T.proportionWrong)]);
    for (const [score, severity] of scores) {
      if (SEVERITY_RANK[severity] > SEVERITY_RANK[worstSeverity] || (severity === worstSeverity && score < worstScore)) {
        worstSeverity = severity; worstScore = score; worstPart = i;
      }
    }
  });
  const p = parts[worstPart]!;
  const anchor = mapStroke(frame, [pointAt(u, (p.from + p.to) / 2)], 'toUser')[0]!;
  return result('shape', 'instructor', worstSeverity, Math.max(0, worstScore), feedback('shape', worstSeverity, anchor),
    { part: worstPart + 1, angle: p.angle, bend: p.bend, proportion: p.proportion });
}

const SEVERITY_RANK: Record<Severity, number> = { ok: 0, close: 1, wrong: 2 };

export const worst = (a: Severity, b: Severity): Severity => (SEVERITY_RANK[a] >= SEVERITY_RANK[b] ? a : b);

export function feedback(id: MessageId, severity: Severity, anchor: Point | null, args: MessageArgs = {}): Feedback {
  return { id, text: text(id, args, severity), severity, anchor };
}

/**
 * A check's result. An instructor check never stops a stroke: its severity is capped at close, and the
 * severity its thresholds gave is kept in `graded` (its feedback's text still says how far off it is).
 */
export function result(
  check: CheckName, role: CheckRole, severity: Severity, score: number, fb: Feedback | null, detail?: Record<string, number>,
): CheckResult {
  const capped = role === 'instructor' && severity === 'wrong' ? 'close' : severity;
  return {
    check, role, severity: capped, score, feedback: severity === 'ok' || !fb ? null : { ...fb, severity: capped },
    ...(role === 'instructor' ? { graded: severity } : {}), ...(detail ? { detail } : {}),
  };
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
  return result(check, 'instructor', severity, Math.max(0, 1 - d / wrong),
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
  // The start is where learners aim; the end of a long stroke lands further off for the same care.
  const endClose = Math.max(T.posClose, T.posCloseFrac * r.length) * posFactor;
  const endWrong = Math.max(T.posWrong, T.posWrongFrac * r.length) * posFactor;
  const checks: CheckResult[] = [];
  const rStart = r.median[0]!, rEnd = r.median[r.median.length - 1]!;

  if (u.length < 2) {
    const p = u[0] ?? { x: 0, y: 0 };
    checks.push(positionCheck('start', p, rStart, first, T.posClose * posFactor, T.posWrong * posFactor));
    checks.push(positionCheck('end', p, rEnd, last, endClose, endWrong));
    checks.push(result('length', 'instructor', 'wrong', 0, feedback('tooShort', 'wrong', last), { ratio: 0 }));
    checks.push(result('shape', 'instructor', 'wrong', 0, feedback('tooShort', 'wrong', last)));
    checks.push(anchored(kindCheck(r, u), last));
    return finish(refIndex, checks);
  }

  // Direction: does the stroke fit better drawn the other way round?
  const fwd = meanAligned(u, r.median), rev = meanAligned([...u].reverse(), r.median);
  const reversed = rev < READER.reversedRatio * fwd;
  checks.push(result('direction', 'reader', reversed ? 'wrong' : 'ok', reversed ? 0 : 1,
    feedback('direction', 'wrong', first), { forward: fwd, reversed: rev }));

  checks.push(positionCheck('start', u[0]!, rStart, first, T.posClose * posFactor, T.posWrong * posFactor));
  checks.push(positionCheck('end', u[u.length - 1]!, rEnd, last, endClose, endWrong));

  if (frameTrusted) {
    const ratio = polylineLength(u) / r.length;
    const severity: Severity = ratio < T.lenWrong[0] || ratio > T.lenWrong[1] ? 'wrong'
      : ratio < T.lenClose[0] || ratio > T.lenClose[1] ? 'close' : 'ok';
    checks.push(result('length', 'instructor', severity, Math.min(ratio, 1 / ratio),
      feedback(ratio < 1 ? 'tooShort' : 'tooLong', severity, last), { ratio }));
  }

  checks.push(shapeCheck(r, u, frame, T));
  const kindAt = checks.length;

  let hookMissed = false;
  const spaced = resample(u, Math.max(3, Math.round(polylineLength(u) / HOOK_SAMPLE_SPACING) + 1));
  const heading = Math.abs(toDeg(wrapAngle(finalHeading(u, HEADING_SPAN) - finalHeading(r.median, HEADING_SPAN))));
  if (r.endHook) {
    const h = detectEndHook(spaced, READER.hookTurnMin, USER_HOOK_MIN_TAIL);
    // Cutting a curved hook's flick leaves a curve that still turns; it no longer ends heading the right way.
    hookMissed = !(h !== null && h.sign === r.endHook.sign && heading <= HOOK_HEADING_TOL);
    checks.push(result('hook', 'reader', hookMissed ? 'wrong' : 'ok', hookMissed ? 0 : 1, feedback('missedHook', 'wrong', last),
      { turn: h?.turnDeg ?? 0, heading }));
  } else if (!r.hookOptional) {
    // Where an added hook changes the reading (于's hook on 干's vertical), it is the reader's, and it counts
    // as a hook at the turn that counts for a hook the learner must draw.
    const readerHook = ref.rules?.extraHookIsWrong?.includes(refIndex) ?? false;
    const h = detectEndHook(spaced, readerHook ? READER.hookTurnMin : EXTRA_HOOK_TURN, USER_HOOK_MIN_TAIL);
    // A fold (尺's 横折) turns at the end too; it is a hook only if it ends heading away from the reference.
    const extra = h !== null && h.tailLength >= EXTRA_HOOK_MIN_TAIL && heading > HOOK_HEADING_TOL;
    const detail = { turn: h?.turnDeg ?? 0, heading };
    checks.push(readerHook
      ? result('hook', 'reader', extra ? 'wrong' : 'ok', extra ? 0 : 1, feedback('extraHook', 'wrong', last), detail)
      : result('hook', 'instructor', extra ? 'close' : 'ok', extra ? 0.5 : 1, feedback('extraHook', 'close', last), detail));
  }
  // A missed hook on a stroke the data says is hooked is the hook check's to report; the rest of the
  // stroke must still be the right kind. Without stroke types the hook was only measured, and may be a fold.
  checks.splice(kindAt, 0, anchored(kindCheck(r, u, { withoutHook: hookMissed && r.type !== undefined }), pointAt(learner, 0.5)));
  return finish(refIndex, checks);
}

/** Points a check's feedback at `at` (learner units). */
function anchored(c: CheckResult, at: Point): CheckResult {
  return c.feedback ? { ...c, feedback: { ...c.feedback, anchor: at } } : c;
}

export function finish(refIndex: number, checks: CheckResult[]): StrokeGrade {
  const severity = checks.reduce<Severity>((s, c) => worst(s, c.severity), 'ok');
  return { refIndex, severity, checks, feedback: topFeedback(checks) };
}
