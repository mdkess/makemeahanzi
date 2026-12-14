import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = join(__dirname, '..', 'src', 'grader');

test('grader modules import only each other and never touch the DOM', () => {
  const files = readdirSync(dir).filter((f) => f.endsWith('.ts'));
  expect(files.length).toBeGreaterThan(0);
  for (const f of files) {
    const src = readFileSync(join(dir, f), 'utf8');
    for (const m of src.matchAll(/(?:import|export)[^'"]*from\s*['"]([^'"]+)['"]/g)) {
      expect(m[1], `${f} imports ${m[1]}`).toMatch(/^\.\//);
    }
    expect(src, `${f} uses the DOM`).not.toMatch(/\b(document|window|navigator)\b/);
  }
});
