// Checks how a learner's stroke meets the strokes already drawn, against how the reference strokes meet.
import { feedback, result } from './checks';
import { closestApproach, pointAt, polylineLength } from './geometry';
import type { MessageArgs, MessageId } from './messages';
import { classifyPair } from './relations';
import { thresholds } from './strictness';
import type { CheckResult, CheckRole, Point, Reference, RelationKind, Severity } from './types';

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


type Verdict = { severity: Severity; id: MessageId; args?: MessageArgs } | null;

/**
 * Crossing where the reference doesn't, not crossing where it does, and sticking out or not are the
 * reader's: they change how the character reads. Where a crossing falls, and a gap at a join, are style.
 */
const INSTRUCTOR_VERDICTS: MessageId[] = ['crossPosition', 'shouldTouch'];
const roleOf = (v: Verdict): CheckRole => (v && INSTRUCTOR_VERDICTS.includes(v.id) ? 'instructor' : 'reader');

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
 * Relationship checks between reference stroke `k` and every other stroke the learner has drawn.
 * `userByRef[i]` is the learner's stroke for reference stroke i (learner coordinates), or null.
 */
export function checkRelations(
  ref: Reference, k: number, userByRef: (Point[] | null)[], inkHalfWidth: number, strictness?: number, scale = 1,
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
    const userRel = classifyPair(mine, other, joinDist, inkTouch, refRel?.kind === 'cross' ? 0 : undefined);
    let verdict = judge(refRel?.kind ?? null, userRel?.kind ?? null);
    const anchor = pointAt(mine, userRel ? userRel.ta : 0.5);
    const detail: Record<string, number> = { stroke: j + 1 };
    if (!verdict && refRel?.kind === 'cross' && userRel?.kind === 'cross') {
      const user = { tk: userRel.ta, tj: userRel.tb, lenK: polylineLength(mine) / scale, lenJ: polylineLength(other) / scale };
      verdict = crossingMoved(ref, k, j, user, T.crossClose, T.crossWrong, detail);
    }
    if (!verdict) {
      if (refRel || userRel) out.push(result('relation', 'reader', 'ok', 1, null, detail));
      return;
    }
    out.push(result('relation', roleOf(verdict), verdict.severity, verdict.severity === 'wrong' ? 0 : 0.5,
      feedback(verdict.id, verdict.severity, anchor, { n: j + 1, ...verdict.args }), detail));
  });
  return out;
}
