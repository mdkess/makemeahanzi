import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { appendLog } from '../server/log';

const fresh = () => mkdtempSync(join(tmpdir(), 'practice-log-'));
const read = (file: string) => readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));

test("each event becomes one JSON line in that day's file, stamped with when it was logged", () => {
  const dir = fresh();
  const now = new Date(2026, 11, 17, 9, 30);
  expect(appendLog(dir, '{"type":"stroke","character":"人"}', now)).toBe(true);
  expect(appendLog(dir, '{"type":"hint"}', now)).toBe(true);
  const lines = read(join(dir, '2026-12-17.jsonl'));
  expect(lines.map((l) => l.type)).toEqual(['stroke', 'hint']);
  expect(lines[0]).toMatchObject({ character: '人', loggedAt: now.toISOString() });
});

test('events from the browser tests go to their own file, never the day log', () => {
  const dir = fresh();
  appendLog(dir, '{"type":"stroke","tag":"e2e"}', new Date(2026, 11, 17));
  expect(readdirSync(dir)).toEqual(['e2e.jsonl']);
});

test('a body that is not a JSON object is refused and nothing is written', () => {
  const dir = fresh();
  for (const bad of ['not json', '[1,2]', '"text"', 'null', '']) expect(appendLog(dir, bad), bad).toBe(false);
  expect(readdirSync(dir)).toEqual([]);
});
