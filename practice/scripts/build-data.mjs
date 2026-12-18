// Builds the practice page's data from the repository's graphics.txt, Unicode's Unihan database and
// cnchar-order's stroke names (MIT, https://github.com/theajack/cnchar).
//   public/data/chars/<codepoint>.json  one graphics.txt entry per character, plus `strokeTypes` where
//                                       cnchar-order names the same number of strokes (one letter each)
//   public/data/characters.json         every character with stroke data
//   public/data/pool.json               common simplified characters (Unihan kTGH level 1), in table order
// Usage: node scripts/build-data.mjs [--if-missing]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unzipSync, strFromU8 } from 'fflate';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const graphicsPath = join(root, '..', 'graphics.txt');
const dataDir = join(root, 'public', 'data');
const charsDir = join(dataDir, 'chars');
const cacheDir = join(root, '.cache');
const unihanZip = join(cacheDir, 'Unihan.zip');
const UNIHAN_URL = 'https://www.unicode.org/Public/UCD/latest/ucd/Unihan.zip';
const LEVEL_ONE_MAX = 3500;

const poolPath = join(dataDir, 'pool.json');
const charactersPath = join(dataDir, 'characters.json');

// Bump when the per-character files change shape, so --if-missing rebuilds them.
const DATA_VERSION = 2;
const versionPath = join(charsDir, 'version.json');
const builtVersion = existsSync(versionPath) ? JSON.parse(readFileSync(versionPath, 'utf8')) : 0;

if (process.argv.includes('--if-missing') && builtVersion === DATA_VERSION &&
    existsSync(join(charsDir, '20154.json')) && existsSync(poolPath) && existsSync(charactersPath)) {
  process.exit(0);
}

mkdirSync(charsDir, { recursive: true });
mkdirSync(cacheDir, { recursive: true });

// cnchar-order ships its dictionary inside its bundle: "字":"cjsl", one letter per stroke.
const orderBundle = readFileSync(join(root, 'node_modules', 'cnchar-order', 'cnchar.order.min.js'), 'utf8');
const strokeTypes = new Map([...orderBundle.matchAll(/"(.)":"([a-z]+)"/gu)].map((m) => [m[1], m[2]]));
if (strokeTypes.size < 6000) throw new Error(`cnchar-order stroke names not found (${strokeTypes.size})`);

const characters = [];
let typed = 0;
for (const line of readFileSync(graphicsPath, 'utf8').split('\n')) {
  if (!line.trim()) continue;
  const entry = JSON.parse(line);
  const cp = entry.character.codePointAt(0);
  const types = strokeTypes.get(entry.character);
  if (types?.length === entry.strokes.length) { entry.strokeTypes = types; typed++; }
  writeFileSync(join(charsDir, `${cp}.json`), JSON.stringify(entry));
  characters.push(entry.character);
}
writeFileSync(charactersPath, JSON.stringify(characters));
writeFileSync(versionPath, JSON.stringify(DATA_VERSION));
console.log(`wrote ${characters.length} character files, ${typed} with stroke types`);

if (!existsSync(unihanZip)) {
  console.log(`downloading ${UNIHAN_URL}`);
  const res = await fetch(UNIHAN_URL);
  if (!res.ok) throw new Error(`Unihan download failed: ${res.status}`);
  writeFileSync(unihanZip, Buffer.from(await res.arrayBuffer()));
}
const files = unzipSync(readFileSync(unihanZip), { filter: (f) => f.name === 'Unihan_OtherMappings.txt' });
const mappings = files['Unihan_OtherMappings.txt'];
if (!mappings) throw new Error('Unihan_OtherMappings.txt not found in Unihan.zip');

const known = new Set(characters);
const ranked = [];
for (const line of strFromU8(mappings).split('\n')) {
  const m = /^U\+([0-9A-F]+)\tkTGH\t2013:(\d+)/.exec(line);
  if (!m) continue;
  const n = Number(m[2]);
  const ch = String.fromCodePoint(parseInt(m[1], 16));
  if (n <= LEVEL_ONE_MAX && known.has(ch)) ranked.push([n, ch]);
}
ranked.sort((a, b) => a[0] - b[0]);
writeFileSync(poolPath, JSON.stringify(ranked.map(([, ch]) => ch)));
console.log(`wrote pool of ${ranked.length} common simplified characters`);
