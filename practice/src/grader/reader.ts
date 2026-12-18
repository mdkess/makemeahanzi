// The reader's fixed tolerances, and its stroke-kind check. The reader decides whether a stroke stops: is
// it the stroke a reader expects here, written by the rules of writing? Its tolerances never move with the
// strictness dial, which only moves the instructor.
import { feedback, result } from './checks';
import { compareParts } from './shape';
import type { CheckResult, Point, RefStroke } from './types';

export const READER = {
  /** A stroke is reversed when it fits drawn the other way round at under this fraction of its forward fit. */
  reversedRatio: 0.7,
  /** Minimum turn, in degrees, for a learner's stroke to count as hooked. */
  hookTurnMin: 40,
  /** Stroke kind: the most a part's direction may differ from the reference's, in degrees... */
  kindAngle: 45,
  /** ...times this on the last part of a hooked (or hook-optional) stroke with corners: flicks are free. */
  kindFlickFactor: 1.5,
  /** ...how far a part's share of the stroke may differ, as a ratio either way... */
  kindProportion: 3,
  /** ...and how differently a part may bend (Fréchet distance with both chords on the unit segment). */
  kindBend: 0.45,
  tapLength: 12,
  arrangeMinSep: 80,
  arrangeMaxOverlap: 0.3,
  arrangeSlack: 20,
  lengthOrderMinRatio: 1.35,
  lengthOrderLearnerMin: 0.95,
  splitPrefixFit: 35,
  joinedGain: 0.6,
  joinedLength: 1.3,
  /**
   * Confusable touch rules (巳's stroke 3 closes up to stroke 1; 己's and 已's don't), each with its own limit
   * (reference units), leaving a band between where either reading passes. A rule that the strokes touch
   * fails only on a gap wider than `touchMustGap`; a rule that they stay apart fails only on a gap narrower
   * than `touchMustNotGap`. Measured over 300 natural writings: 巳's gap is under 137 in 98% of them, 已's
   * over 85 in 99%; and half-natural partners still fail (seeds 1–3: 已 written for 巳 151 and up; 巳 for
   * 己 74 at most).
   */
  touchMustGap: 145,
  touchMustNotGap: 80,
  /**
   * A learner tee the other way round from the reference's counts when the end that should lie on the other
   * stroke is at least this far from it (reference units). Natural writing keeps it within about 80; 入
   * written for 人 puts it 230 or more away.
   */
  teeEndAway: 150,
  /**
   * Stroke order before the frame is trusted: the learner's previous stroke and this one, each pairing fitted
   * on its own (uniform scale and translation, so where and how large the learner writes doesn't matter), are
   * taken as swapped when the swapped pairing's mean residual is under `swapFitRatio` times the right one's...
   * Over 300 pool characters (natural, small and off-centre, and bench writing; 5193 pairs), writing in the
   * right order never gave the swapped pairing under 4.3 times the right one's residual; adjacent swaps at
   * strokes 1–3, written naturally or small and off-centre, stayed under 0.2 times it.
   */
  swapFitRatio: 0.5,
  /**
   * ...and the swapped pairing fits as a correct pair does: under this mean residual (reference units). Correct
   * pairs in natural writing stay under 49 (40 in 99%); so do the swapped pairings of the swaps above.
   */
  swapGoodFit: 80,
} as const;

/** Names of the cnchar-order stroke letters. The ambiguous letters (x w y v e) have none. */
export const STROKE_NAMES: Record<string, string> = {
  c: '横折', j: '横', s: '撇', l: '捺', f: '竖', g: '竖钩', k: '点', d: '点', n: '撇折', z: '竖折折钩', i: '提',
  t: '弯钩', p: '横折提', q: '横折折折', h: '竖提', m: '撇点', u: '竖弯钩', o: '横斜钩', r: '横折钩', b: '竖弯',
  a: '横折折撇',
};

export interface KindOptions {
  /**
   * Leave the hook out: the learner missed the hook of a stroke the data says is hooked, which the hook
   * check reports. The rest of the stroke is still judged.
   */
  withoutHook?: boolean;
}

/**
 * Is the learner's stroke (`u`, in reference units) the same kind of stroke as `r`? Part by part, as the
 * instructor's shape check sees it, but with a reader's tolerances: it fails only on a part that turns the
 * wrong way, bends unlike it, or takes a share of the stroke that no hand-written version of it would.
 */
export function kindCheck(r: RefStroke, u: Point[], opts: KindOptions = {}): CheckResult {
  const name = r.type === undefined ? undefined : STROKE_NAMES[r.type];
  const fail = (detail: Record<string, number>) =>
    result('kind', 'reader', 'wrong', 0, feedback('strokeKind', 'wrong', null, name ? { name } : {}), detail);
  if (u.length < 2) return fail({ part: 0 });
  const parts = compareParts(u, r.median, r.corners);
  const hooked = parts.length > 1 && (r.endHook !== null || r.hookOptional);
  const judged = opts.withoutHook && parts.length > 1 ? parts.slice(0, -1) : parts;
  let worst = 0, worstPart = 0;
  judged.forEach((p, i) => {
    const angleLimit = READER.kindAngle * (hooked && i === parts.length - 1 ? READER.kindFlickFactor : 1);
    const ratio = Math.max(p.proportion, 1 / Math.max(p.proportion, 1e-6));
    // How far past its limit each measure is, as a fraction of the limit: above 1 fails.
    const over = Math.max(p.angle / angleLimit, p.bend / READER.kindBend,
      parts.length > 1 ? Math.log(ratio) / Math.log(READER.kindProportion) : 0);
    if (over > worst) { worst = over; worstPart = i; }
  });
  const p = judged[worstPart]!;
  const detail = { part: worstPart + 1, angle: p.angle, bend: p.bend, proportion: p.proportion };
  return worst > 1 ? fail(detail) : result('kind', 'reader', 'ok', 1 - worst, null, detail);
}
