import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { RawCharacter } from '../src/grader/types';

const CHARS_DIR = join(__dirname, '..', 'public', 'data', 'chars');

export function loadRaw(ch: string): RawCharacter {
  const cp = ch.codePointAt(0);
  if (cp === undefined) throw new Error('empty character');
  return JSON.parse(readFileSync(join(CHARS_DIR, `${cp}.json`), 'utf8')) as RawCharacter;
}
