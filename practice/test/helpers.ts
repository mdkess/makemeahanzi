import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pointAt, polylineLength, resample } from '../src/grader/geometry';
import type { Point, RawCharacter, TimedPoint } from '../src/grader/types';

const CHARS_DIR = join(__dirname, '..', 'public', 'data', 'chars');

export function loadRaw(ch: string): RawCharacter {
  const cp = ch.codePointAt(0);
  if (cp === undefined) throw new Error('empty character');
  return JSON.parse(readFileSync(join(CHARS_DIR, `${cp}.json`), 'utf8')) as RawCharacter;
}

export const timed = (pts: Point[]): TimedPoint[] => pts.map((p, i) => ({ x: p.x, y: p.y, t: i * 8 }));

/** The first `fraction` of a median, by length. */
export const prefix = (m: Point[], fraction: number): Point[] => resample(
  [m[0]!, ...m.filter((_, k) => polylineLength(m.slice(0, k + 1)) < fraction * polylineLength(m)), pointAt(m, fraction)], 40);
