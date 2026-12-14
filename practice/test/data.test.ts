import { readFileSync } from 'node:fs';
import { loadRaw } from './helpers';

const poolPath = 'public/data/pool.json';

test('pool is common simplified characters', () => {
  const pool: string[] = JSON.parse(readFileSync(poolPath, 'utf8'));
  expect(pool.length).toBeGreaterThan(3000);
  expect(pool.length).toBeLessThanOrEqual(3500);
  expect(pool).toContain('人'); expect(pool).toContain('打'); expect(pool).toContain('学');
  expect(pool).not.toContain('學');
  expect(pool.indexOf('人')).toBeLessThan(pool.indexOf('打'));
});

test('per-character files round-trip graphics.txt', () => {
  const r = loadRaw('打');
  expect(r.character).toBe('打'); expect(r.strokes).toHaveLength(5); expect(r.medians).toHaveLength(5);
});
