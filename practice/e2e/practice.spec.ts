import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { draw, load, reference, toScreen } from './helpers';

const graded = '#g-ink path.ok, #g-ink path.close, #g-ink path.wrong';

test('writing 人 correctly keeps the ink and shows the overlay', async ({ page }) => {
  await load(page, '人');
  const R = reference('人');
  for (const s of R.strokes) await draw(page, s.median);
  await expect(page.locator('#g-ink path.ok, #g-ink path.close')).toHaveCount(2);
  await expect(page.locator('#g-overlay')).toBeVisible();
  await expect(page.locator('#g-overlay path').first()).toBeAttached();
});

test('a reversed stroke fades and says why', async ({ page }) => {
  await load(page, '人');
  await draw(page, [...reference('人').strokes[0]!.median].reverse());
  await expect(page.locator('#g-ink path.fading')).toHaveCount(1);
  await expect(page.locator('#g-notes')).toContainText('Wrong direction');
});

test('Review Focus 3: bad character input is explained and the page keeps working', async ({ page }) => {
  await load(page, '人');
  for (const bad of ['A', '', '學學', '𠀀']) {
    await page.locator('#char-input').fill(bad);
    await page.locator('#char-input').press('Enter');
    await expect(page.locator('#message')).toContainText('Type a single Chinese character from the dataset');
  }
  await draw(page, reference('人').strokes[0]!.median);
  await expect(page.locator('#g-ink path.ok, #g-ink path.close')).toHaveCount(1);
});

test('Review Focus 2: a second finger is ignored mid-stroke', async ({ page }) => {
  await load(page, '人');
  const m = reference('人').strokes[0]!.median;
  await draw(page, m.slice(0, 2), { release: false });
  const p = await toScreen(page, { x: 800, y: 800 });
  await page.dispatchEvent('svg#surface', 'pointerdown',
    { pointerId: 7, pointerType: 'touch', isPrimary: false, clientX: p.x, clientY: p.y, button: 0, buttons: 1 });
  const end = await toScreen(page, m[m.length - 1]!);
  await page.mouse.move(end.x, end.y, { steps: 10 });
  await page.mouse.up();
  await expect(page.locator('#g-ink path')).toHaveCount(1);
});

test('Review Focus 2: a cancelled pointer ends and grades the stroke', async ({ page }) => {
  await load(page, '人');
  await draw(page, reference('人').strokes[0]!.median, { release: false });
  await page.dispatchEvent('svg#surface', 'pointercancel', { pointerId: 1, pointerType: 'mouse', isPrimary: true });
  await page.mouse.up();
  await expect(page.locator(graded)).toHaveCount(1);
});

test('Review Focus 4: resizing mid-character keeps strokes aligned', async ({ page }) => {
  await load(page, '人');
  const R = reference('人');
  await draw(page, R.strokes[0]!.median);
  await page.setViewportSize({ width: 500, height: 900 });
  await draw(page, R.strokes[1]!.median);
  await expect(page.locator('#g-ink path.ok, #g-ink path.close')).toHaveCount(2);
});

test('Free mode: write 打 with strokes 3 and 4 swapped, then Done', async ({ page }) => {
  await load(page, '打');
  await page.locator('#mode').selectOption('free');
  const s = reference('打').strokes;
  for (const i of [0, 1, 3, 2, 4]) await draw(page, s[i]!.median);
  await page.locator('#done').click();
  await expect(page.locator('#message')).toContainText('Strokes 3 and 4 are in the wrong order');
  await expect(page.locator('#g-ink path')).toHaveCount(5);
  await expect(page.locator(graded)).toHaveCount(5);
  await expect(page.locator('#replay')).toBeVisible();
  await page.locator('#retry').click();
  await expect(page.locator('#g-ink path')).toHaveCount(0);
});

test('review fix 4: long notes stay inside the writing box', async ({ page }) => {
  await load(page, '打');
  // 打's rising stroke starts at the far left; drawn second, where the 竖钩 belongs, it gets a long message
  // anchored there. (Drawn first, it reads as a 横 and passes: before the frame is trusted, a stroke the
  // reader passes is not named as a later one.)
  const R = reference('打');
  await draw(page, R.strokes[0]!.median);
  await draw(page, R.strokes[2]!.median);
  const note = page.locator('#g-notes text').first();
  await expect(note).toContainText('Wrong direction — start from the other end');
  const box = (await page.locator('svg#surface').boundingBox())!;
  const nb = (await note.boundingBox())!;
  expect(nb.x).toBeGreaterThanOrEqual(box.x - 1);
  expect(nb.x + nb.width).toBeLessThanOrEqual(box.x + box.width + 1);
});

test('review fix 5: the debug panel shows thresholds, and a saved attempt carries a whole-character label', async ({ page }) => {
  await load(page, '人');
  await page.locator('#debug-toggle').click();
  const R = reference('人');
  for (const s of R.strokes) await draw(page, s.median);
  await expect(page.locator('#debug')).toContainText('threshold');
  await page.locator('#debug select[data-character]').selectOption('wrong');
  const download = page.waitForEvent('download');
  await page.locator('#save-attempt').click();
  const file = await (await download).path();
  const { readFileSync } = await import('node:fs');
  const saved = JSON.parse(readFileSync(file, 'utf8'));
  expect(saved.expected.character).toBe('wrong');
  expect(saved.expected.strokes).toHaveLength(2);
});

test('review fix 5: Free-mode debug lists checks per stroke', async ({ page }) => {
  await load(page, '人');
  await page.locator('#mode').selectOption('free');
  await page.locator('#debug-toggle').click();
  for (const s of reference('人').strokes) await draw(page, s.median);
  await page.locator('#done').click();
  await expect(page.locator('#debug')).toContainText('Stroke 1');
  await expect(page.locator('#debug')).toContainText('Stroke 2');
});

test('every graded stroke is logged with its points, pointer and grade', async ({ page }) => {
  const file = join(dirname(fileURLToPath(import.meta.url)), '..', 'logs', 'e2e.jsonl');
  const lines = () => (existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').filter(Boolean) : []);
  const before = lines().length;
  await load(page, '人');
  await draw(page, reference('人').strokes[0]!.median);
  await expect(page.locator(graded)).toHaveCount(1);
  await expect.poll(() => lines().slice(before).map((l) => JSON.parse(l)).find((e) => e.type === 'stroke'))
    .toMatchObject({ character: '人', mode: 'guided', strokeIndex: 0, pointerType: 'mouse' });
  const ev = lines().slice(before).map((l) => JSON.parse(l)).find((e) => e.type === 'stroke');
  expect(ev.points.length).toBeGreaterThan(10);
  expect(['ok', 'close']).toContain(ev.grade.severity);
  expect(ev.grade.checks.map((c: { check: string }) => c.check)).toContain('shape');
});

test('guided: a stroke far from the font\'s position is kept, with no note while writing', async ({ page }) => {
  await load(page, '人');
  const m = reference('人').strokes[0]!.median;
  await draw(page, m.map((p) => ({ x: p.x, y: p.y + 150 })));
  await expect(page.locator(graded)).toHaveCount(1);
  await page.waitForTimeout(900);
  await expect(page.locator('#g-ink path')).toHaveCount(1);
  await expect(page.locator('#g-ink path.fading')).toHaveCount(0);
  await expect(page.locator('#g-notes text')).toHaveCount(0);
});

test('guided: a close stroke looks like an ok one while writing; its note marks it at the end', async ({ page }) => {
  await load(page, '十');
  const R = reference('十');
  const m = R.strokes[0]!.median;
  const a = (25 * Math.PI) / 180;
  const o = m[0]!;
  const tilted = m.map((p) => ({
    x: o.x + (p.x - o.x) * Math.cos(a) - (p.y - o.y) * Math.sin(a),
    y: o.y + (p.x - o.x) * Math.sin(a) + (p.y - o.y) * Math.cos(a),
  }));
  await draw(page, tilted);
  await expect(page.locator('#g-ink path.ok')).toHaveCount(1);
  await expect(page.locator('#g-ink path.close')).toHaveCount(0);
  await expect(page.locator('#g-notes text')).toHaveCount(0);
  await page.locator('#debug-toggle').click();
  await expect(page.locator('#debug .sev-close').first()).toBeAttached();
  await draw(page, R.strokes[1]!.median);
  await expect(page.locator('#g-overlay')).toBeVisible();
  await expect(page.locator('#message')).not.toContainText('nicely done');
  // Each note shown (here one per stroke: its end, and the crossing it moved) marks the stroke it came from.
  const notes = (await page.locator('#message').innerText()).split(' · ');
  expect(notes).toHaveLength(2);
  await expect(page.locator('#g-ink path.close')).toHaveCount(2);
});

test('guided: an accidental tap leaves no ink, no note and no graded stroke', async ({ page }) => {
  await load(page, '人');
  await draw(page, reference('人').strokes[0]!.median);
  await expect(page.locator('#message')).toContainText('stroke 2 of 2');
  const p = await toScreen(page, { x: 500, y: 700 });
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(100);
  await expect(page.locator('#g-ink path')).toHaveCount(1);
  await expect(page.locator('#g-notes text')).toHaveCount(0);
  await expect(page.locator('#message')).toContainText('stroke 2 of 2');
  await page.locator('#debug-toggle').click();
  await expect(page.locator('#debug')).toContainText('Last stroke');
  await expect(page.locator('#debug h4', { hasText: 'Stroke' })).toHaveCount(1);
  await expect(page.locator('#debug select[data-i]')).toHaveCount(1);
});

test('free: a tall, narrow 打 in the corner reads', async ({ page }) => {
  await load(page, '打');
  await page.locator('#mode').selectOption('free');
  const rot = (8 * Math.PI) / 180, cos = Math.cos(rot), sin = Math.sin(rot);
  for (const s of reference('打').strokes) {
    await draw(page, s.median.map((p) => {
      const x0 = p.x * 0.6, y0 = p.y * 1.5;
      const x1 = x0 + 0.2 * y0;
      return { x: 200 + 0.35 * (cos * x1 - sin * y0), y: 200 + 0.35 * (sin * x1 + cos * y0) };
    }));
  }
  await page.locator('#done').click();
  await expect(page.locator('#message')).toContainText('reads well');
});

test('free: a split stroke is named', async ({ page }) => {
  await load(page, '口');
  await page.locator('#mode').selectOption('free');
  const s = reference('口').strokes;
  await draw(page, s[0]!.median);
  const m = s[1]!.median;
  const half = Math.floor(m.length / 2);
  await draw(page, m.slice(0, half + 1));
  await draw(page, m.slice(half));
  await draw(page, s[2]!.median);
  await page.locator('#done').click();
  await expect(page.locator('#message')).toContainText('Write this as one stroke');
  const notes = await page.locator('#g-notes text').allTextContents();
  expect(notes.filter((t) => t.includes('Write this as one stroke'))).toHaveLength(1);
});

test('debug panel shows each check\'s role', async ({ page }) => {
  await load(page, '人');
  await page.locator('#debug-toggle').click();
  await draw(page, reference('人').strokes[0]!.median);
  await expect(page.locator('#debug th', { hasText: 'role' })).toHaveCount(1);
  await expect(page.locator('#debug tr.sev-ok td:nth-child(2)', { hasText: /^reader$/ }).first()).toBeVisible();
  await expect(page.locator('#debug tr.sev-ok td:nth-child(2)', { hasText: /^instructor$/ }).first()).toBeVisible();
});

/** A polyline turned by `deg` degrees about its first point. */
const tilt = (m: { x: number; y: number }[], deg: number) => {
  const a = (deg * Math.PI) / 180, o = m[0]!;
  return m.map((p) => ({
    x: o.x + (p.x - o.x) * Math.cos(a) - (p.y - o.y) * Math.sin(a),
    y: o.y + (p.x - o.x) * Math.sin(a) + (p.y - o.y) * Math.cos(a),
  }));
};

test('free: a character that reads shows the note behind its close stroke, and marks only that stroke', async ({ page }) => {
  await load(page, '打');
  await page.locator('#mode').selectOption('free');
  const strokes = reference('打').strokes.map((s) => s.median);
  for (const [i, m] of strokes.entries()) await draw(page, i === 0 ? tilt(m, 20) : m);
  await page.locator('#done').click();
  await expect(page.locator('#message')).toHaveText('打 reads well · End a bit higher');
  await expect(page.locator('#g-ink path.close')).toHaveCount(1);
  await expect(page.locator('#g-ink path').nth(0)).toHaveClass(/\bclose\b/);
});

test('free: of many close strokes, only the two behind the notes are marked', async ({ page }) => {
  await load(page, '打');
  await page.locator('#mode').selectOption('free');
  const strokes = reference('打').strokes.map((s) => s.median);
  // 丁's 竖钩 turned 25° about its start: every stroke gets a close note, and two are shown.
  for (const [i, m] of strokes.entries()) await draw(page, i === 4 ? tilt(m, 25) : m);
  await page.locator('#done').click();
  const notes = (await page.locator('#message').innerText()).split(' · ');
  expect(notes[0]).toBe('打 reads well');
  expect(notes.slice(1)).toHaveLength(2);
  await expect(page.locator('#g-ink path.close')).toHaveCount(2);
  await expect(page.locator('#g-ink path.ok')).toHaveCount(3);
});

test('guided: small writing with two stroke notes ends with two notes, not four', async ({ page }) => {
  await load(page, '十');
  const R = reference('十');
  const half = (m: { x: number; y: number }[]) => m.map((p) => ({ x: 100 + p.x * 0.5, y: 100 + p.y * 0.5 }));
  await draw(page, half(tilt(R.strokes[0]!.median, 25)));
  await draw(page, half(R.strokes[1]!.median));
  await expect(page.locator('#g-overlay')).toBeVisible();
  // Its strokes' notes (an end, the crossing) outrank "You're writing small" and the drift.
  const notes = (await page.locator('#message').innerText()).split(' · ');
  expect(notes).toHaveLength(2);
  expect(notes.join(' · ')).not.toContain('small');
  await expect(page.locator('#g-ink path.close')).toHaveCount(2);
});

test('guided: 亻 written 竖 first is stopped for its order, and both strokes go back', async ({ page }) => {
  await load(page, '们');
  const R = reference('们');
  await draw(page, R.strokes[1]!.median);
  await expect(page.locator('#message')).toContainText('stroke 2 of 5');
  await draw(page, R.strokes[0]!.median);
  await expect(page.locator('#g-notes text')).toHaveText('Strokes 1 and 2 are in the wrong order: write stroke 1 first');
  await expect(page.locator('#message')).toContainText('stroke 1 of 5');
  await expect(page.locator('#g-ink path')).toHaveCount(0);
  // Written again in the right order, the character finishes with nothing stopped.
  for (const s of R.strokes) await draw(page, s.median);
  await expect(page.locator('#g-overlay')).toBeVisible();
  await expect(page.locator('#g-ink path.wrong')).toHaveCount(0);
  await expect(page.locator('#g-ink path.ok, #g-ink path.close')).toHaveCount(5);
});

test('free: the finish log records the notes shown', async ({ page }) => {
  const file = join(dirname(fileURLToPath(import.meta.url)), '..', 'logs', 'e2e.jsonl');
  const lines = () => (existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').filter(Boolean) : []);
  const before = lines().length;
  await load(page, '打');
  await page.locator('#mode').selectOption('free');
  const strokes = reference('打').strokes.map((s) => s.median);
  for (const [i, m] of strokes.entries()) await draw(page, i === 0 ? tilt(m, 20) : m);
  await page.locator('#done').click();
  await expect(page.locator('#message')).toHaveText('打 reads well · End a bit higher');
  await expect.poll(() => lines().slice(before).map((l) => JSON.parse(l)).find((e) => e.type === 'finish'))
    .toMatchObject({ character: '打', mode: 'free', notes: ['end'] });
});
