// Writes golden fixtures: synthetic attempts for 打, 我 and 口 in every mistake category, labelled with
// what the grader must say. Run with: npx tsx scripts/make-fixtures.ts
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepareReference, type RawCharacter, type Reference, type TimedPoint } from '../src/grader/index';
import { mulberry32 } from '../src/bench/rng';
import { replayAttempt } from '../src/bench/replay';
import {
  addCrossing, addHook, crossToTee, dropHook, extraStroke, omitStroke, removeCrossing, reverseStroke, shiftStart,
  shorten, swapOrder, touchToGap, writeCharacter, wrongStrokeMistake, splitStroke, joinStrokes, type Mistake,
} from '../src/bench/synth';
import type { AttemptFile } from '../src/page/attempt';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'fixtures');
mkdirSync(out, { recursive: true });
const load = (ch: string): Reference => prepareReference(
  JSON.parse(readFileSync(join(root, 'public', 'data', 'chars', `${ch.codePointAt(0)}.json`), 'utf8')) as RawCharacter);

const STRICTNESS = 0.5;
const round = (strokes: TimedPoint[][]) => strokes.map((s) => s.map((p) => ({ x: +p.x.toFixed(2), y: +p.y.toFixed(2), t: p.t })));

function save(name: string, ref: Reference, mode: 'guided' | 'free', strokes: TimedPoint[][], target?: number, expect?: string) {
  const rounded = round(strokes);
  const r = replayAttempt(ref, mode, rounded, STRICTNESS);
  const attempt: AttemptFile = {
    character: ref.character, mode, strictness: STRICTNESS, strokes: rounded,
    expected: {
      strokes: r.strokes.map((g, i) => (i === target && expect ? { severity: g.severity, messageId: expect as never } : { severity: g.severity })),
      character: r.character,
    },
  };
  writeFileSync(join(out, `${name}.json`), JSON.stringify(attempt, null, 1));
  console.log(name, r.character);
}

for (const ch of ['打', '我', '口']) {
  const ref = load(ch);
  const rand = mulberry32(7);
  const tag = `${ch.codePointAt(0)}`;
  save(`${tag}-correct-guided`, ref, 'guided', writeCharacter(ref, rand));
  save(`${tag}-correct-free`, ref, 'free', writeCharacter(ref, rand));
  const guided: [string, Mistake | null][] = [
    ['reverse', reverseStroke(ref, 1, rand)], ['dropHook', dropHook(ref, rand)], ['shiftStart', shiftStart(ref, rand)],
    ['shorten', shorten(ref, rand)], ['crossToTee', crossToTee(ref, rand)], ['touchToGap', touchToGap(ref, rand)],
    ['wrongStroke', wrongStrokeMistake(ref, rand)], ['addCrossing', addCrossing(ref, rand)],
    ['removeCrossing', removeCrossing(ref, rand)], ['addHook', addHook(ref, rand)],
  ];
  for (const [name, m] of guided) if (m) save(`${tag}-${name}`, ref, 'guided', m.strokes.slice(0, m.target + 1), m.target, m.expect);
  const free: [string, Mistake | null][] = [
    ['swapOrder', swapOrder(ref, rand)], ['omitStroke', omitStroke(ref, rand)], ['extraStroke', extraStroke(ref, rand)],
  ];
  for (const [name, m] of free) if (m) save(`${tag}-${name}`, ref, 'free', m.strokes);
  // Drawn after the others so adding them leaves the older fixtures' strokes as they were.
  const later: [string, Mistake | null][] = [['splitStroke', splitStroke(ref, rand)], ['joinStrokes', joinStrokes(ref, rand)]];
  for (const [name, m] of later) if (m) save(`${tag}-${name}`, ref, 'guided', m.strokes.slice(0, m.target + 1), m.target, m.expect);
}
