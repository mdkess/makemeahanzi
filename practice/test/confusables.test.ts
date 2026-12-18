import { readFileSync } from 'node:fs';
import { CONFUSABLE_GROUPS, CONFUSABLE_RULES } from '../src/grader/confusables';
import { gradeFree } from '../src/grader/free';
import { readerFails } from '../src/grader/guided';
import { text, type MessageId } from '../src/grader/messages';
import { prepareReference } from '../src/grader/reference';
import type { Reference } from '../src/grader/types';
import { gradeEveryStroke } from '../src/bench/replay';
import { mulberry32 } from '../src/bench/rng';
import { NATURAL_VARIATION, writeVaried, type Variation } from '../src/bench/synth';
import { loadRaw } from './helpers';

const refs = new Map<string, Reference>();
const ref = (ch: string) => {
  if (!refs.has(ch)) refs.set(ch, prepareReference(loadRaw(ch)));
  return refs.get(ch)!;
};

/**
 * Half of NATURAL_VARIATION: every distance, angle, length change and slant halved; the aspect factor halved
 * on a log scale (its square root), and the size range halved toward full size.
 */
const N = NATURAL_VARIATION;
const HALF_NATURAL: Variation = {
  length: N.length / 2, angleDeg: N.angleDeg / 2, shift: N.shift / 2, aspect: Math.sqrt(N.aspect), shear: N.shear / 2,
  scale: [(1 + N.scale[0]) / 2, 1], offset: N.offset / 2, drift: N.drift / 2, wobble: N.wobble / 2, overshoot: N.overshoot / 2,
};

/**
 * For each ordered pair, `Y as X` (Y's reference written as an attempt at X), the reasons that tell them
 * apart: the reader must give at least one. Pairs not listed are told apart by none of the reader's
 * mechanisms (see the rulings in the task report): 己 and 已.
 */
const DISTINGUISHED_BY: Record<string, MessageId[]> = {
  '士 as 土': ['lengthOrder'], '土 as 士': ['lengthOrder'],
  '末 as 未': ['lengthOrder'], '未 as 末': ['lengthOrder'],
  '巳 as 己': ['shouldNotTouch'], '巳 as 已': ['shouldNotTouch'], '己 as 巳': ['shouldTouch'], '已 as 巳': ['shouldTouch'],
  '入 as 人': ['teeEnd'], '人 as 入': ['teeEnd'],
  '犬 as 大': ['extra'], '太 as 大': ['extra'], '大 as 犬': ['missing'], '大 as 太': ['missing'],
  '太 as 犬': ['missing'], '犬 as 太': ['missing'],
  '曰 as 日': ['confusableShape'], '日 as 曰': ['confusableShape'],
  '千 as 干': ['strokeKind'], '干 as 千': ['strokeKind'], '于 as 千': ['strokeKind'], '千 as 于': ['strokeKind'],
  '干 as 于': ['missedHook'], '于 as 干': ['extraHook'],
  '夫 as 天': ['shouldNotStickOut'], '天 as 夫': ['shouldCross', 'shouldStickOut'],
  '力 as 刀': ['shouldNotStickOut'], '刀 as 力': ['shouldCross', 'shouldStickOut'],
};

const orderedPairs = CONFUSABLE_GROUPS.flatMap((g) => g.flatMap((x) => g.filter((y) => y !== x).map((y) => [x, y] as const)));

describe('confusable characters', () => {
  test('every ordered pair in a group is either told apart or ruled out', () => {
    const ruledOut = ['已 as 己', '己 as 已'];
    const keys = orderedPairs.map(([x, y]) => `${y} as ${x}`);
    expect(keys.filter((k) => !ruledOut.includes(k)).sort()).toEqual(Object.keys(DISTINGUISHED_BY).sort());
  });

  test.each(orderedPairs.filter(([x, y]) => DISTINGUISHED_BY[`${y} as ${x}`]))(
    'the reader does not read %s in writing of %s, and says why', (x, y) => {
      const want = DISTINGUISHED_BY[`${y} as ${x}`]!;
      for (let seed = 1; seed <= 3; seed++) {
        const res = gradeFree(ref(x), writeVaried(ref(y), mulberry32(seed), HALF_NATURAL), { strictness: 0.5 });
        const ids = res.reader.issues.map((i) => i.id);
        expect(res.reader.reads, `${y} as ${x}, seed ${seed}`).toBe(false);
        expect(ids.some((id) => want.includes(id)), `${y} as ${x}, seed ${seed}: ${ids.join(', ')}`).toBe(true);
      }
    });

  test.each(orderedPairs.filter(([x, y]) => DISTINGUISHED_BY[`${y} as ${x}`]))(
    'guided mode does not read %s in writing of %s either', (x, y) => {
      for (let seed = 1; seed <= 3; seed++) {
        const written = writeVaried(ref(y), mulberry32(seed), HALF_NATURAL);
        const grades = gradeEveryStroke(ref(x), written, { strictness: 0.5 });
        // Guided mode takes exactly the reference's strokes: it never finishes a character a stroke short, and
        // takes no stroke past its last (犬 for 大 can't be written there).
        const caught = grades.some(readerFails) || written.length !== ref(x).strokes.length;
        expect(caught, `${y} as ${x}, seed ${seed}: ${grades.map((g) => g.severity).join(' ')}`).toBe(true);
      }
    });

  test.each([...new Set(CONFUSABLE_GROUPS.flat())])('%s written naturally reads as itself', (x) => {
    for (let seed = 1; seed <= 10; seed++) {
      const res = gradeFree(ref(x), writeVaried(ref(x), mulberry32(seed), HALF_NATURAL), { strictness: 0.5 });
      expect(res.reader.issues.map((i) => i.text), `${x}, seed ${seed}`).toEqual([]);
      expect(res.reader.reads).toBe(true);
    }
  });

  test('人 written for 入 keeps both strokes matched, so the reader can say which ends on which', () => {
    // The affine refit, fitted to 人's strokes paired with 入's, loses 人's 撇: the first match is kept.
    for (let seed = 1; seed <= 6; seed++) {
      const res = gradeFree(ref('入'), writeVaried(ref('人'), mulberry32(seed), HALF_NATURAL), { strictness: 0.5 });
      expect({ missing: res.missing, extra: res.extra }, `seed ${seed}`).toEqual({ missing: [], extra: [] });
    }
  });

  test('the rules are attached to the reference', () => {
    expect(ref('日').rules).toEqual(CONFUSABLE_RULES['日']);
    expect(ref('日').rules?.aspect?.min).toBeGreaterThan(1);
    expect(ref('永').rules).toBeUndefined();
  });
});

describe('guided mode', () => {
  test('a squat 日 is stopped at its last stroke, not before', () => {
    for (let seed = 1; seed <= 3; seed++) {
      const grades = gradeEveryStroke(ref('日'), writeVaried(ref('曰'), mulberry32(seed), HALF_NATURAL), { strictness: 0.5 });
      expect(grades.slice(0, -1).map((g) => g.severity), `seed ${seed}`).not.toContain('wrong');
      const last = grades[grades.length - 1]!;
      expect(last.severity).toBe('wrong');
      expect(last.checks.find((c) => c.check === 'confusable')).toMatchObject({ role: 'reader', severity: 'wrong' });
      expect(last.feedback?.text).toBe('This looks like 曰: make it taller');
    }
  });

  test('入 written for 人 is stopped at its second stroke, for the stroke that ends on the other', () => {
    const grades = gradeEveryStroke(ref('人'), writeVaried(ref('入'), mulberry32(1), HALF_NATURAL), { strictness: 0.5 });
    const tee = grades[1]!.checks.find((c) => c.feedback?.id === 'teeEnd');
    expect(tee).toMatchObject({ role: 'reader', severity: 'wrong' });
    expect(tee!.feedback!.text).toBe('This stroke should end on stroke 1');
  });

  test('巳 written for 己 is stopped at its third stroke, which closes up to stroke 1', () => {
    const grades = gradeEveryStroke(ref('己'), writeVaried(ref('巳'), mulberry32(1), HALF_NATURAL), { strictness: 0.5 });
    expect(grades.slice(0, 2).map((g) => g.severity)).not.toContain('wrong');
    expect(grades[2]!.checks.find((c) => c.feedback?.id === 'shouldNotTouch')).toMatchObject({ role: 'reader', severity: 'wrong' });
    expect(grades[2]!.feedback?.text).toBe('This stroke should stay clear of stroke 1');
  });

  test('a 于 hook on 干\'s vertical stops it', () => {
    const grades = gradeEveryStroke(ref('干'), writeVaried(ref('于'), mulberry32(1), HALF_NATURAL), { strictness: 0.5 });
    const hook = grades[2]!.checks.find((c) => c.check === 'hook');
    expect(hook).toMatchObject({ role: 'reader', severity: 'wrong' });
    expect(hook!.feedback!.id).toBe('extraHook');
  });

  test('an added hook on a stroke with no rule is still only the instructor\'s', () => {
    // 千's vertical has no rule: 于's 竖钩 written for it is a note, not a stop.
    const grades = gradeEveryStroke(ref('千'), writeVaried(ref('于'), mulberry32(1), HALF_NATURAL), { strictness: 0.5 });
    expect(grades[2]!.checks.find((c) => c.check === 'hook')).toMatchObject({ role: 'instructor', severity: 'close' });
  });
});

test('copy for the confusable messages', () => {
  expect(text('teeEnd', { n: 2, on: 'this' })).toBe('This stroke should end on stroke 2');
  expect(text('teeEnd', { n: 2, on: 'other' })).toBe('Stroke 2 should end on this stroke');
  expect(text('shouldNotTouch', { n: 1 })).toBe('This stroke should stay clear of stroke 1');
  expect(text('confusableShape', { like: '曰', make: 'taller' })).toBe('This looks like 曰: make it taller');
});

test('each character with a confusable rule, written naturally, is almost never stopped by it', () => {
  // Full NATURAL_VARIATION, per character: a pooled rate would hide one character stopped often.
  const SEEDS = 60;
  const RULE_IDS: MessageId[] = ['shouldTouch', 'shouldNotTouch', 'confusableShape', 'extraHook', 'teeEnd'];
  const ruled = (f: { id: MessageId } | null | undefined) => !!f && RULE_IDS.includes(f.id);
  const over: string[] = [];
  for (const ch of ['巳', '已', '己', '日', '曰', '干', '于']) {
    const r = ref(ch);
    let free = 0, guided = 0;
    for (let seed = 1; seed <= SEEDS; seed++) {
      const written = writeVaried(r, mulberry32(seed), NATURAL_VARIATION);
      if (gradeFree(r, written, { strictness: 0.5 }).reader.issues.some(ruled)) free++;
      const grades = gradeEveryStroke(r, written, { strictness: 0.5 });
      if (grades.some((g) => g.checks.some((c) => c.role === 'reader' && c.severity === 'wrong' && ruled(c.feedback)))) guided++;
    }
    if (free / SEEDS > 0.02 || guided / SEEDS > 0.02) over.push(`${ch}: free ${free}/${SEEDS}, guided ${guided}/${SEEDS}`);
  }
  expect(over).toEqual([]);
}, 120_000);

test('natural variation is almost never stopped for tee direction or confusable rules', () => {
  const pool: string[] = JSON.parse(readFileSync('public/data/pool.json', 'utf8'));
  const NEW: MessageId[] = ['teeEnd', 'shouldNotTouch', 'confusableShape'];
  const isNew = (c: { role: string; severity: string; check: string; feedback: { id: MessageId } | null }) =>
    c.role === 'reader' && c.severity === 'wrong' &&
    (NEW.includes(c.feedback!.id) || c.feedback!.id === 'shouldTouch' || (c.check === 'hook' && c.feedback!.id === 'extraHook'));
  let strokes = 0;
  const failures: string[] = [];
  for (const ch of pool.slice(0, 150)) {
    const r = ref(ch);
    for (const seed of [1, 2]) {
      const written = writeVaried(r, mulberry32(seed), NATURAL_VARIATION);
      const guided = gradeEveryStroke(r, written, { strictness: 0.5 });
      const free = gradeFree(r, written, { strictness: 0.5 });
      for (const [mode, grades] of [['guided', guided], ['free', free.grades]] as const) {
        grades.forEach((g, i) => {
          strokes++;
          const bad = g?.checks.find(isNew);
          if (bad) failures.push(`${mode} ${ch} s${i + 1} seed ${seed} ${bad.feedback?.text}`);
        });
      }
      if (free.reader.issues.some((f) => f.id === 'confusableShape')) failures.push(`free ${ch} seed ${seed} shape`);
    }
  }
  const rate = failures.length / strokes;
  if (rate > 0.003) console.log(`natural variation: ${failures.length} new-rule failures in ${strokes} strokes`, failures.slice(0, 30));
  expect(rate).toBeLessThanOrEqual(0.003);
}, 120_000);
