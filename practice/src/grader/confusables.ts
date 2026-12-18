// Confusable characters, and the rules the reader adds for them. Most confusable pairs are already told
// apart by the reader's general checks (stroke count, kind, hooks, crossings, tee direction, length
// order); a rule is added here only where a pair differs in something those checks leave free. Only
// data and geometry here: the checks that read these rules live in relationCheck, checks and guided.
import { bbox } from './geometry';
import type { Point } from './types';

export const CONFUSABLE_GROUPS: string[][] = [
  ['土', '士'], ['未', '末'], ['己', '已', '巳'], ['人', '入'],
  ['大', '犬', '太'], ['日', '曰'], ['干', '千', '于'], ['天', '夫'], ['刀', '力'],
];

/** Stroke numbers are 0-based reference stroke indices. */
export interface ReaderRules {
  /** Height ÷ width of the learner's whole writing must stay within these. */
  aspect?: { min?: number; max?: number };
  /**
   * Strokes `a` and `b` must touch (`must: true`) or must stay apart (`must: false`), judged by their gap
   * against READER.touchMustGap and READER.touchMustNotGap, not at the relation checks' join distance.
   */
  touch?: { a: number; b: number; must: boolean }[];
  /** An added hook on these strokes changes the reading: their extra-hook check is the reader's, and fails. */
  extraHookIsWrong?: number[];
}

/**
 * 日 is tall (height ÷ width 1.68 in the reference) and 曰 squat (1.02). Each has its own limit, leaving a
 * band between them where either passes: over 300 natural writings 日 stays above 1.22 in 99% and 曰 below
 * 1.36 in all, while 曰 written for 日 at half natural variation reaches 1.16 and 日 written for 曰 1.69 at
 * least. In 巳 stroke 3 closes up to stroke 1 (their medians 41 units apart); in 己 (230) and 已 (179) it
 * doesn't. 于's 竖钩 written on 干's vertical makes it 于.
 */
export const CONFUSABLE_RULES: Record<string, ReaderRules> = {
  '日': { aspect: { min: 1.19 } },
  '曰': { aspect: { max: 1.45 } },
  '己': { touch: [{ a: 0, b: 2, must: false }] },
  '已': { touch: [{ a: 0, b: 2, must: false }] },
  '巳': { touch: [{ a: 0, b: 2, must: true }] },
  '干': { extraHookIsWrong: [2] },
};

/** The characters `ch` may be taken for, as the learner is told ("This looks like 曰"). */
export const partnersOf = (ch: string): string =>
  (CONFUSABLE_GROUPS.find((g) => g.includes(ch)) ?? []).filter((c) => c !== ch).join(' or ');

export interface AspectVerdict { ratio: number; make: 'taller' | 'wider' | null; center: Point }

/** Height ÷ width of the learner's writing, and which way it must change to meet `rule`. */
export function aspectVerdict(rule: NonNullable<ReaderRules['aspect']>, strokes: Point[][]): AspectVerdict | null {
  const pts = strokes.flat();
  if (pts.length < 2) return null;
  const b = bbox(pts);
  const ratio = (b.maxY - b.minY) / Math.max(b.maxX - b.minX, 1e-6);
  const make = rule.min !== undefined && ratio < rule.min ? 'taller' : rule.max !== undefined && ratio > rule.max ? 'wider' : null;
  return { ratio, make, center: { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 } };
}
