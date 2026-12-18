import { prepareReference } from '../src/grader/reference';
import { angleOf, pointAt, wrapAngle, toDeg } from '../src/grader/geometry';
import { classifyPair } from '../src/grader/relations';
import { loadRaw } from './helpers';

const ref = (ch: string) => prepareReference(loadRaw(ch));

test('fake start hooks are trimmed: first segment follows the stroke', () => {
  for (const ch of ['人', '何', '什', '打']) {
    for (const s of ref(ch).strokes) {
      const m = s.median;
      const first = angleOf(m[0]!, m[1]!);
      const main = angleOf(m[0]!, pointAt(m, 0.3));
      expect(Math.abs(toDeg(wrapAngle(first - main))), `${ch} stroke ${s.index + 1}`).toBeLessThanOrEqual(30);
    }
  }
});

test('coordinates are flipped to y-down box units', () => {
  const r = ref('人');
  // 人's first stroke starts near the top of the box and ends low on the left.
  const m = r.strokes[0]!.median;
  expect(m[0]!.y).toBeLessThan(m[m.length - 1]!.y);
});

test('real end hooks are detected', () => {
  const hooked: [string, number][] = [
    ['打', 2], ['打', 5], ['小', 1], ['了', 2], ['戈', 2], ['心', 2], ['子', 2], ['水', 1], ['找', 2],
  ];
  for (const [ch, n] of hooked) expect(ref(ch).strokes[n - 1]!.endHook, `${ch} stroke ${n}`).not.toBeNull();
});

test('strokes without hooks, including tiny end tails, have none', () => {
  const plain: [string, number][] = [['打', 1], ['打', 3], ['打', 4], ['土', 2], ['士', 2], ['口', 2], ['我', 2]];
  for (const [ch, n] of plain) expect(ref(ch).strokes[n - 1]!.endHook, `${ch} stroke ${n}`).toBeNull();
});

test('a fold is not a hook, even where the font rounds a short second leg', () => {
  // 横折 (尺 巳 只 吕 改), 撇折 (红) and 竖弯 (西) turn once and stop; the font's corner can look like a hook.
  const folds: [string, number][] = [['尺', 1], ['巳', 1], ['只', 2], ['吕', 2], ['改', 1], ['红', 1], ['西', 5]];
  for (const [ch, n] of folds) expect(ref(ch).strokes[n - 1]!.endHook, `${ch} stroke ${n}`).toBeNull();
});

test('a flick too small to measure in the font is graded neither way', () => {
  // 以's 竖提 and 比's 竖提 end in a flick the font draws too small to find.
  for (const [ch, n] of [['以', 1], ['比', 2]] as const) {
    const s = ref(ch).strokes[n - 1]!;
    expect(s.endHook, `${ch} stroke ${n}`).toBeNull();
    expect(s.hookOptional, `${ch} stroke ${n}`).toBe(true);
  }
});

test('横撇 and 横钩 share one stroke type, so neither is graded on a hook', () => {
  for (const [ch, n] of [['欠', 2], ['写', 2], ['子', 1]] as const) {
    const s = ref(ch).strokes[n - 1]!;
    expect(s.endHook, `${ch} stroke ${n}`).toBeNull();
    expect(s.hookOptional, `${ch} stroke ${n}`).toBe(true);
  }
});

test('without stroke types, hooks come from the shape alone', () => {
  const { strokeTypes: _, ...raw } = loadRaw('尺');
  const s = prepareReference(raw).strokes[0]!;
  expect(s.endHook).not.toBeNull();
  expect(s.hookOptional).toBe(false);
});

test('打: the vertical crosses the first horizontal partway down', () => {
  const rel = ref('打').relations.find((r) => [r.a, r.b].sort().join() === '0,1');
  expect(rel?.kind).toBe('cross');
  const tVertical = rel!.a === 1 ? rel!.ta : rel!.tb;
  expect(tVertical).toBeGreaterThan(0.15);
  expect(tVertical).toBeLessThan(0.5);
});

test('干: the vertical starts on the top horizontal (tee) and crosses the second', () => {
  const rels = ref('干').relations;
  const top = rels.find((r) => [r.a, r.b].sort().join() === '0,2');
  expect(top).toMatchObject({ kind: 'tee', a: 2, b: 0 });
  const mid = rels.find((r) => [r.a, r.b].sort().join() === '1,2');
  expect(mid?.kind).toBe('cross');
});

test('口: corners touch, nothing crosses', () => {
  const rels = ref('口').relations;
  expect(rels.some((r) => r.kind === 'cross')).toBe(false);
  expect(rels.filter((r) => r.kind === 'touch' || r.kind === 'tee').length).toBeGreaterThanOrEqual(2);
});

test('十: exactly one relation, a cross', () => {
  const rels = ref('十').relations;
  expect(rels).toHaveLength(1);
  expect(rels[0]!.kind).toBe('cross');
});

/** How far along the raw median (box units) the trimmed stroke starts. */
function trimmedAway(ch: string, n: number): number {
  const raw = loadRaw(ch).medians[n - 1]!.map(([x, y]) => ({ x, y: 900 - y }));
  const start = ref(ch).strokes[n - 1]!.median[0]!;
  let along = 0;
  for (let i = 0; i < raw.length; i++) {
    if (raw[i]!.x === start.x && raw[i]!.y === start.y) return along;
    along += Math.hypot(raw[i + 1]!.x - raw[i]!.x, raw[i + 1]!.y - raw[i]!.y);
  }
  throw new Error('trimmed start is not a point of the raw median');
}

test('an entry that curls in over two short segments is trimmed (喷 stroke 7)', () => {
  expect(trimmedAway('喷', 7)).toBeGreaterThan(40);
});

test('the first leg of a folded stroke is kept, however sharp the fold', () => {
  const folded: [string, number][] = [['明', 6], ['几', 2], ['多', 1], ['多', 4], ['殊', 3], ['哟', 8], ['艺', 4]];
  for (const [ch, n] of folded) expect(trimmedAway(ch, n), `${ch} stroke ${n}`).toBeLessThanOrEqual(80);
});

test('brush-head entries up to 80 units are still trimmed', () => {
  for (const [ch, n] of [['右', 2], ['尾', 4], ['曹', 5]] as [string, number][]) {
    expect(trimmedAway(ch, n), `${ch} stroke ${n}`).toBeGreaterThan(30);
  }
});

test('trimming a stroke start never removes a crossing the reference has', () => {
  for (const ch of ['柔', '革', '破', '苇', '俺', '悖', '课', '挣', '女', '在', '存', '怀']) {
    const r = ref(ch);
    for (const rel of r.relations.filter((x) => x.kind === 'cross')) {
      const trimmed = classifyPair(r.strokes[rel.a]!.median, r.strokes[rel.b]!.median, 52);
      expect(trimmed?.kind, `${ch} strokes ${rel.a + 1}×${rel.b + 1}`).toBe('cross');
    }
  }
});

test('strokes count as touching only where the font draws them joined, not where they nearly meet', () => {
  const pair = (ch: string, a: number, b: number) =>
    ref(ch).relations.find((r) => [r.a, r.b].sort().join() === [a - 1, b - 1].sort().join());
  // White space between the strokes in the font: no touch expected.
  expect(pair('仿', 6, 2), '仿: 方 does not reach 亻').toBeUndefined();
  expect(pair('大', 3, 1), '大: the 捺 starts below the horizontal').toBeUndefined();
  expect(pair('是', 8, 5)).toBeUndefined();
  // Joined in the font: still expected.
  expect(pair('仿', 6, 4)?.kind).toBe('tee');
  expect(pair('大', 3, 2)?.kind).toBe('tee');
  expect(pair('口', 1, 3)?.kind).toBe('touch');
});
