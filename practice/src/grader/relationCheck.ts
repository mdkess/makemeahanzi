// Checks how a learner's stroke meets the strokes already drawn, against how the reference strokes meet.
import { feedback, result } from './checks';
import { closestApproach, pointAt, polylineLength } from './geometry';
import type { MessageArgs, MessageId } from './messages';
import { READER } from './reader';
import { classifyPair } from './relations';
import { thresholds } from './strictness';
import type { CheckResult, CheckRole, Point, Reference, Relation, RelationKind, Severity } from './types';

type UserKind = RelationKind | null;

/** Inked strokes this close (box units) still count as touching: allows for pen jitter. */
export const INK_TOUCH_SLACK = 12;
/**
 * Where the reference strokes join, a sliver of white this wide (box units, about 8px on a phone) between
 * the learner's strokes still counts as joined: learners aim for the join and land near it.
 */
export const JOIN_GAP = 28;
/**
 * ...and so does a gap up to the font's own (its centre lines, scaled to the learner's writing) plus this:
 * the font's strokes are much wider than the learner's ink, and where a brush entry was trimmed away the
 * centre lines of joined strokes can be 60 units apart or more.
 */
export const JOIN_SLACK = 20;

type Verdict = { severity: Severity; id: MessageId; args?: MessageArgs; role?: CheckRole } | null;

/**
 * Crossing where the reference doesn't, not crossing where it does, sticking out or not, and which stroke
 * of a tee ends on the other are the reader's: they change how the character reads. Where a crossing falls,
 * and a gap at a join, are style (unless a confusable touch rule makes the gap the reader's).
 */
const INSTRUCTOR_VERDICTS: MessageId[] = ['crossPosition', 'shouldTouch'];
const roleOf = (v: Verdict): CheckRole => v?.role ?? (v && INSTRUCTOR_VERDICTS.includes(v.id) ? 'instructor' : 'reader');

/**
 * Both cross, but is it in the right place? Compares where the crossing falls along each stroke with the
 * reference, measured on the trimmed medians the learner is shown, as a fraction of the reference stroke.
 * Along each stroke it is measured from whichever end agrees better: a stroke drawn too long at one end
 * (its length is graded on its own) doesn't move a crossing that sits in the right place.
 */
function crossingMoved(
  ref: Reference, k: number, j: number, user: { tk: number; tj: number; lenK: number; lenJ: number },
  close: number, wrong: number, detail: Record<string, number>,
): Verdict {
  const c = closestApproach(ref.strokes[k]!.median, ref.strokes[j]!.median);
  // Positive: the learner's crossing lies further along the stroke than the reference's.
  const shift = (userT: number, userLen: number, refT: number, refLen: number) => {
    const fromStart = (userT * userLen - refT * refLen) / refLen;
    const fromEnd = ((1 - refT) * refLen - (1 - userT) * userLen) / refLen;
    return Math.abs(fromStart) <= Math.abs(fromEnd) ? fromStart : fromEnd;
  };
  const dk = shift(user.tk, user.lenK, c.ta, ref.strokes[k]!.length);
  const dj = shift(user.tj, user.lenJ, c.tb, ref.strokes[j]!.length);
  detail.crossShiftThis = dk;
  detail.crossShiftOther = dj;
  const worstShift = Math.abs(dk) >= Math.abs(dj) ? { d: dk, on: 'this' as const } : { d: dj, on: 'other' as const };
  const size = Math.abs(worstShift.d);
  if (size <= close) return null;
  return {
    severity: size > wrong ? 'wrong' : 'close', id: 'crossPosition',
    args: { toward: worstShift.d > 0 ? 'start' : 'end', on: worstShift.on },
  };
}

function judge(refKind: UserKind, userKind: UserKind): Verdict {
  const meets = (k: UserKind) => k === 'tee' || k === 'touch';
  if (refKind === 'cross') {
    if (userKind === 'cross') return null;
    return { severity: 'wrong', id: meets(userKind) ? 'shouldStickOut' : 'shouldCross' };
  }
  if (meets(refKind)) {
    if (userKind === 'cross') return { severity: 'wrong', id: 'shouldNotStickOut' };
    if (userKind === null) return { severity: 'close', id: 'shouldTouch' };
    return null;
  }
  // The reference strokes don't meet: only an added crossing matters.
  return userKind === 'cross' ? { severity: 'wrong', id: 'shouldNotCross' } : null;
}

/**
 * Where the reference has a tee (stroke `a`'s end lies on `b`), a learner tee the other way round reads as
 * another character (人 and 入): which stroke ends on which is the reader's. It must be the same meeting the
 * other way round: `b` ends there from the side of the reference's meeting (its start if that lies in b's
 * first half), and the end of `a` that should lie on `b` is well away from it, at least READER.teeEndAway.
 * Strokes that meet in more than one place (互's middle; 刃's 撇 drawn apart, whose hook then reaches it),
 * and corners where a hand's overhang flips which end lies nearest (已's 横 on its 竖), are no reversal.
 * `ender` is the stroke whose end lies on the other in the learner's writing; `tb` is where along `b` the
 * learner's strokes meet.
 */
function teeDirection(
  rel: Relation, ender: number, tb: number, k: number, userByRef: (Point[] | null)[], scale: number,
): Verdict {
  if (ender === rel.a || (tb < 0.5) !== (rel.tb < 0.5)) return null;
  const a = userByRef[rel.a]!, b = userByRef[rel.b]!;
  const end = rel.ta < 0.5 ? a[0]! : a[a.length - 1]!;
  if (closestApproach([end], b).dist / scale < READER.teeEndAway) return null;
  return { severity: 'wrong', id: 'teeEnd', args: { on: rel.a === k ? 'this' : 'other' } };
}

/**
 * A confusable touch rule on strokes k and j, given the learner's gap between them (reference units). A
 * rule that they touch fails on a gap wider than READER.touchMustGap, and is the reader's then (the plain
 * relation check calls a gap at a join only a note); a rule that they stay apart fails on a gap narrower
 * than READER.touchMustNotGap. Either keeps a failure the reader already has for the pair, which says more.
 */
function touchRule(must: boolean, gap: number, verdict: Verdict): Verdict {
  if (verdict?.severity === 'wrong' && roleOf(verdict) === 'reader') return verdict;
  if (must && gap > READER.touchMustGap) return { severity: 'wrong', id: 'shouldTouch', role: 'reader' };
  if (!must && gap < READER.touchMustNotGap) return { severity: 'wrong', id: 'shouldNotTouch' };
  return verdict;
}

/** The shortest part of either reference stroke that lies past where they cross (reference units). */
function crossProtrusion(ref: Reference, k: number, j: number): number {
  const c = closestApproach(ref.strokes[k]!.median, ref.strokes[j]!.median);
  const past = (t: number, length: number) => Math.min(t, 1 - t) * length;
  return Math.min(past(c.ta, ref.strokes[k]!.length), past(c.tb, ref.strokes[j]!.length));
}

/**
 * The learner's size for the reader's tee and touch rules on two strokes: their own lengths against the
 * reference's. Used while the frame is untrusted: fitted to one stroke, it takes a wrong-shaped stroke's size
 * for the writing's (人's long 撇 written as 入's short one puts it at 1.3 for writing at 0.75).
 */
function pairScale(ref: Reference, k: number, j: number, mine: Point[], other: Point[]): number {
  return (polylineLength(mine) + polylineLength(other)) / (ref.strokes[k]!.length + ref.strokes[j]!.length);
}

/**
 * Relationship checks between reference stroke `k` and every other stroke the learner has drawn.
 * `userByRef[i]` is the learner's stroke for reference stroke i (learner coordinates), or null. `scale` is the
 * frame's; with `frameTrusted` false, the tee and touch rules measure against the two strokes' own size instead.
 */
export function checkRelations(
  ref: Reference, k: number, userByRef: (Point[] | null)[], inkHalfWidth: number, strictness?: number, scale = 1,
  frameTrusted = true,
): CheckResult[] {
  const T = thresholds(strictness);
  const mine = userByRef[k];
  if (!mine || mine.length === 0) return [];
  const out: CheckResult[] = [];
  userByRef.forEach((other, j) => {
    if (j === k || !other || other.length === 0) return;
    const refRel = ref.relations.find((r) => (r.a === k && r.b === j) || (r.a === j && r.b === k));
    const inkTouch = 2 * inkHalfWidth + INK_TOUCH_SLACK;
    // Where the font joins the strokes, a small visible gap still counts as joined.
    const joinDist = refRel && refRel.kind !== 'cross' ? Math.max(2 * inkHalfWidth + JOIN_GAP,
      scale * (closestApproach(ref.strokes[k]!.median, ref.strokes[j]!.median).dist + JOIN_SLACK)) : inkTouch;
    // Where the reference crosses, any protrusion past the other stroke's ink counts, however long the stroke.
    // The ink is a fixed width, so in small writing a crossing the font puts well inside a stroke falls within
    // an ink's width of its end: a stroke counts as sticking out when it protrudes over half what the font's
    // does at the learner's size, up to the usual ink allowance.
    const endDist = refRel?.kind === 'cross' ? Math.min(inkTouch, crossProtrusion(ref, k, j) * scale) : inkTouch;
    const userRel = classifyPair(mine, other, joinDist, endDist, refRel?.kind === 'cross' ? 0 : undefined);
    let verdict = judge(refRel?.kind ?? null, userRel?.kind ?? null);
    const ruleScale = frameTrusted ? scale : pairScale(ref, k, j, mine, other);
    if (!verdict && refRel?.kind === 'tee' && userRel?.kind === 'tee') {
      verdict = teeDirection(refRel, userRel.first === 'a' ? k : j, refRel.b === k ? userRel.ta : userRel.tb, k, userByRef, ruleScale);
    }
    const rule = ref.rules?.touch?.find((t) => (t.a === k && t.b === j) || (t.a === j && t.b === k));
    const near = rule ? closestApproach(mine, other) : null;
    if (rule && near) verdict = touchRule(rule.must, near.dist / ruleScale, verdict);
    const anchor = pointAt(mine, userRel?.ta ?? near?.ta ?? 0.5);
    const detail: Record<string, number> = { stroke: j + 1, ...(near ? { gap: near.dist / ruleScale } : {}) };
    if (!verdict && refRel?.kind === 'cross' && userRel?.kind === 'cross') {
      const user = { tk: userRel.ta, tj: userRel.tb, lenK: polylineLength(mine) / scale, lenJ: polylineLength(other) / scale };
      verdict = crossingMoved(ref, k, j, user, T.crossClose, T.crossWrong, detail);
    }
    if (!verdict) {
      if (refRel || userRel || rule) out.push(result('relation', 'reader', 'ok', 1, null, detail));
      return;
    }
    out.push(result('relation', roleOf(verdict), verdict.severity, verdict.severity === 'wrong' ? 0 : 0.5,
      feedback(verdict.id, verdict.severity, anchor, { n: j + 1, ...verdict.args }), detail));
  });
  return out;
}
