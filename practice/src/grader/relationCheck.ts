// Checks how a learner's stroke meets the strokes already drawn, against how the reference strokes meet.
import { feedback, result } from './checks';
import { closestApproach, pointAt } from './geometry';
import type { MessageArgs, MessageId } from './messages';
import { classifyPair } from './relations';
import { thresholds } from './strictness';
import type { CheckResult, Point, Reference, RelationKind, Severity } from './types';

type UserKind = RelationKind | null;

/** Inked strokes this close (box units) still count as touching: allows for pen jitter. */
export const INK_TOUCH_SLACK = 12;

type Verdict = { severity: Severity; id: MessageId; args?: MessageArgs } | null;

/**
 * Both cross, but is it in the right place? Compares where the crossing falls along each stroke (as a
 * fraction of its length) with the reference, measured on the trimmed medians the learner is shown.
 */
function crossingMoved(
  ref: Reference, k: number, j: number, userTk: number, userTj: number, close: number, wrong: number,
  detail: Record<string, number>,
): Verdict {
  const c = closestApproach(ref.strokes[k]!.median, ref.strokes[j]!.median);
  const dk = userTk - c.ta, dj = userTj - c.tb;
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
  ref: Reference, k: number, userByRef: (Point[] | null)[], inkHalfWidth: number, strictness?: number,
): CheckResult[] {
  const T = thresholds(strictness);
  const mine = userByRef[k];
  if (!mine || mine.length === 0) return [];
  const out: CheckResult[] = [];
  userByRef.forEach((other, j) => {
    if (j === k || !other || other.length === 0) return;
    const refRel = ref.relations.find((r) => (r.a === k && r.b === j) || (r.a === j && r.b === k));
    const userRel = classifyPair(mine, other, 2 * inkHalfWidth + INK_TOUCH_SLACK);
    let verdict = judge(refRel?.kind ?? null, userRel?.kind ?? null);
    const anchor = pointAt(mine, userRel ? userRel.ta : 0.5);
    const detail: Record<string, number> = { stroke: j + 1 };
    if (!verdict && refRel?.kind === 'cross' && userRel?.kind === 'cross') {
      verdict = crossingMoved(ref, k, j, userRel.ta, userRel.tb, T.crossClose, T.crossWrong, detail);
    }
    if (!verdict) {
      if (refRel || userRel) out.push(result('relation', 'ok', 1, null, detail));
      return;
    }
    out.push(result('relation', verdict.severity, verdict.severity === 'wrong' ? 0 : 0.5,
      feedback(verdict.id, verdict.severity, anchor, { n: j + 1, ...verdict.args }), detail));
  });
  return out;
}
