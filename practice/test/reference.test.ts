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
