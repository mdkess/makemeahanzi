import { readFileSync } from 'node:fs';
import { prepareReference, type Reference } from '../src/grader/index';
import { rate, runBench, type BenchReport } from '../src/bench/bench';
import { loadRaw } from './helpers';

const pool: string[] = JSON.parse(readFileSync('public/data/pool.json', 'utf8'));
const chars = pool.slice(0, 300);
const refs = new Map<string, Reference>(chars.map((c) => [c, prepareReference(loadRaw(c))]));

function table(label: string, r: BenchReport) {
  console.log(`\n${label}`);
  console.table(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, {
    n: v.n, hitRate: rate(v).toFixed(3), wrong: v.wrong,
    closeNotes: Object.entries(v.closeNotes).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([w, c]) => `${w} ×${c}`).join('; '),
    topMiss: Object.entries(v.reasons).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([w, c]) => `${w} ×${c}`).join('; '),
  }])));
}

test('the grader passes varied correct writing and catches each kind of mistake', () => {
  const r = runBench(chars, refs, 42, { strictness: 0.5 });
  table('strictness 0.5', r);
  expect(rate(r.correctGuided)).toBeGreaterThanOrEqual(0.97);
  expect(rate(r.correctFree)).toBeGreaterThanOrEqual(0.97);
  for (const k of ['reverse', 'dropHook', 'shiftStart', 'shorten', 'crossToTee', 'swapOrder', 'omitStroke', 'extraStroke',
    'wrongStroke', 'addCrossing', 'removeCrossing', 'addHook'] as const) {
    expect(rate(r[k]), k).toBeGreaterThanOrEqual(0.9);
  }
  for (const k of ['splitStroke', 'joinStrokes'] as const) expect(rate(r[k]), k).toBeGreaterThanOrEqual(0.9);
  for (const k of ['stretched', 'earlyMistake', 'guidedPlaced'] as const) expect(rate(r[k]), k).toBeGreaterThanOrEqual(0.97);
  expect(r.touchToGap.wrong).toBe(0);
}, 300_000);
