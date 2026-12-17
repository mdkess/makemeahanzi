import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { prepareReference, type Point, type RawCharacter, type Reference } from '../src/grader/index';
import { resample } from '../src/grader/geometry';

export function reference(ch: string): Reference {
  const raw = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'data', 'chars', `${ch.codePointAt(0)}.json`), 'utf8'));
  return prepareReference(raw as RawCharacter);
}

/** Box units → page coordinates on the writing surface. */
export async function toScreen(page: Page, p: Point) {
  const b = (await page.locator('svg#surface').boundingBox())!;
  return { x: b.x + (p.x / 1024) * b.width, y: b.y + (p.y / 1024) * b.height };
}

/** Draws a polyline (box units) with the mouse. */
export async function draw(page: Page, pts: Point[], opts: { release?: boolean } = {}) {
  const dense = resample(pts, 30);
  const first = await toScreen(page, dense[0]!);
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  for (const p of dense.slice(1)) {
    const s = await toScreen(page, p);
    await page.mouse.move(s.x, s.y, { steps: 2 });
  }
  if (opts.release !== false) await page.mouse.up();
}

export async function load(page: Page, ch: string) {
  // ?e2e tags this page's log events so they never mix with real practice.
  await page.goto('/?e2e');
  await page.locator('#char-input').fill(ch);
  await page.locator('#char-input').press('Enter');
  await page.waitForFunction((c) => document.body.dataset.character === c, ch);
}
