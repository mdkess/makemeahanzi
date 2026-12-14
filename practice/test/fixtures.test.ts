import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { prepareReference } from '../src/grader/index';
import { replayAttempt } from '../src/bench/replay';
import type { AttemptFile } from '../src/page/attempt';
import { loadRaw } from './helpers';

const dir = join(__dirname, '..', 'fixtures');
const files = (sub = ''): string[] => readdirSync(join(dir, sub), { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? files(join(sub, e.name)) : e.name.endsWith('.json') ? [join(sub, e.name)] : []);

test('there are golden fixtures', () => expect(files().length).toBeGreaterThan(20));

describe.each(files())('%s', (file) => {
  test('the grader says what the fixture expects', () => {
    const a = JSON.parse(readFileSync(join(dir, file), 'utf8')) as Required<AttemptFile>;
    const r = replayAttempt(prepareReference(loadRaw(a.character)), a.mode, a.strokes, a.strictness);
    a.expected.strokes.forEach((want, i) => {
      const got = r.strokes[i]!;
      expect(got.severity, `stroke ${i + 1}`).toBe(want.severity);
      if (want.messageId) {
        // The expected message must be among the stroke's findings; its own severity may be milder than the
        // stroke's overall verdict (an extra hook is "close" on a stroke that is wrong for other reasons).
        expect(got.checks.some((c) => c.feedback?.id === want.messageId && c.severity !== 'ok'),
          `stroke ${i + 1} says ${want.messageId}`).toBe(true);
      }
    });
    if (a.expected.character) expect(r.character).toBe(a.expected.character);
  });
});
