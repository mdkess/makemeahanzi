// Dev page: writes characters many times with adjustable, natural-looking variation and shows what the
// grader says about each attempt, to get a feel for how forgiving it is.
import type { Reference, Severity } from '../grader/index';
import { mulberry32 } from '../bench/rng';
import { replayEvery } from '../bench/replay';
import { NATURAL_VARIATION, NO_VARIATION, writeVaried, type Variation } from '../bench/synth';
import { loadCharacter } from './data';
import { drawOutlines, pathD, svgEl } from './render';

type Knob = { key: string; label: string; min: number; max: number; step: number; fmt: (v: number) => string };
const KNOBS: Knob[] = [
  { key: 'length', label: 'Length ±', min: 0, max: 0.5, step: 0.01, fmt: (v) => `${Math.round(v * 100)}%` },
  { key: 'angleDeg', label: 'Angle ±', min: 0, max: 25, step: 0.5, fmt: (v) => `${v}°` },
  { key: 'shift', label: 'Stroke shift', min: 0, max: 120, step: 1, fmt: (v) => `${v}` },
  { key: 'aspect', label: 'Squash ×/÷', min: 1, max: 1.6, step: 0.01, fmt: (v) => v.toFixed(2) },
  { key: 'shear', label: 'Slant ±', min: 0, max: 0.3, step: 0.01, fmt: (v) => v.toFixed(2) },
  { key: 'size', label: 'Smallest size', min: 0.3, max: 1, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%` },
  { key: 'offset', label: 'Off-centre', min: 0, max: 200, step: 5, fmt: (v) => `${v}` },
  { key: 'drift', label: 'Proportions', min: 0, max: 150, step: 5, fmt: (v) => `${v}` },
  { key: 'wobble', label: 'Wobble', min: 0, max: 30, step: 1, fmt: (v) => `${v}` },
  { key: 'overshoot', label: 'Overshoot', min: 0, max: 40, step: 1, fmt: (v) => `${v}` },
  { key: 'strictness', label: 'Strictness', min: 0, max: 1, step: 0.05, fmt: (v) => v.toFixed(2) },
  { key: 'count', label: 'Per character', min: 1, max: 24, step: 1, fmt: (v) => `${v}` },
];

type Values = Record<string, number>;
const fromVariation = (v: Variation, rest: Values): Values => ({
  length: v.length, angleDeg: v.angleDeg, shift: v.shift, aspect: v.aspect, shear: v.shear, size: v.scale[0],
  offset: v.offset, drift: v.drift, wobble: v.wobble, overshoot: v.overshoot, ...rest,
});
const PRESETS: Record<string, Values> = {
  perfect: fromVariation(NO_VARIATION, { strictness: 0.5, count: 4 }),
  natural: fromVariation(NATURAL_VARIATION, { strictness: 0.5, count: 8 }),
  sloppy: fromVariation({
    length: 0.3, angleDeg: 12, shift: 50, aspect: 1.3, shear: 0.15, scale: [0.5, 1], offset: 120, drift: 90, wobble: 16, overshoot: 20,
  }, { strictness: 0.5, count: 8 }),
};

const $ = <T extends Element>(s: string) => document.querySelector(s) as T;
const values: Values = { ...PRESETS.natural! };
let seed = 1;
const inputs = new Map<string, HTMLInputElement>();

for (const k of KNOBS) {
  const label = document.createElement('label');
  const input = Object.assign(document.createElement('input'), { type: 'range', min: k.min, max: k.max, step: k.step });
  const out = document.createElement('output');
  label.append(k.label, input, out);
  $('#sliders').append(label);
  inputs.set(k.key, input);
  input.addEventListener('input', () => { values[k.key] = Number(input.value); out.textContent = k.fmt(values[k.key]!); markPreset(); schedule(); });
}

function sync() {
  for (const k of KNOBS) {
    const input = inputs.get(k.key)!;
    input.value = String(values[k.key]);
    (input.nextElementSibling as HTMLOutputElement).textContent = k.fmt(values[k.key]!);
  }
  markPreset();
}

function markPreset() {
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-preset]')) {
    const p = PRESETS[b.dataset.preset!]!;
    b.classList.toggle('on', KNOBS.every((k) => k.key === 'count' || p[k.key] === values[k.key]));
  }
}

const variation = (): Variation => ({
  length: values.length!, angleDeg: values.angleDeg!, shift: values.shift!, aspect: values.aspect!, shear: values.shear!,
  scale: [Math.min(values.size!, 1), 1], offset: values.offset!, drift: values.drift!, wobble: values.wobble!, overshoot: values.overshoot!,
});

const cache = new Map<string, Reference | null>();
async function refs(): Promise<Reference[]> {
  const out: Reference[] = [];
  for (const ch of [...$<HTMLInputElement>('#chars').value.trim()]) {
    if (!cache.has(ch)) cache.set(ch, await loadCharacter(ch));
    const r = cache.get(ch);
    if (r) out.push(r);
  }
  return out;
}

const RANK: Record<Severity, number> = { ok: 0, close: 1, wrong: 2 };

function card(ref: Reference, rand: () => number) {
  const strokes = writeVaried(ref, rand, variation());
  const { grades, state } = replayEvery(ref, strokes, { strictness: values.strictness! });
  const svg = svgEl('svg', { viewBox: '0 0 1024 1024' });
  const grid = svgEl('g', { class: 'grid' });
  grid.append(svgEl('rect', { x: 4, y: 4, width: 1016, height: 1016 }), svgEl('line', { x1: 512, y1: 4, x2: 512, y2: 1020 }),
    svgEl('line', { x1: 4, y1: 512, x2: 1020, y2: 512 }));
  const outline = svgEl('g', { class: 'outline' });
  drawOutlines(outline, ref.outlines, state.frame);
  const ink = svgEl('g', { class: 'ink' });
  const nums = svgEl('g');
  const list = document.createElement('ul');
  let worst: Severity = 'ok';
  strokes.forEach((s, i) => {
    const g = grades[i]!;
    ink.append(svgEl('path', { d: pathD(s), class: g.severity }));
    const n = svgEl('text', { x: s[0]!.x - 20, y: s[0]!.y - 20, class: 'num' });
    n.textContent = String(i + 1);
    nums.append(n);
    if (RANK[g.severity] > RANK[worst]) worst = g.severity;
    for (const c of g.checks) {
      if (c.severity === 'ok' || !c.feedback) continue;
      const li = document.createElement('li');
      li.className = c.severity;
      li.textContent = `${i + 1}: ${c.feedback.text}`;
      li.title = JSON.stringify(c.detail ?? {});
      list.append(li);
    }
  });
  if (!list.children.length) list.innerHTML = '<li class="clean">No notes</li>';
  svg.append(grid, outline, ink, nums);
  const div = document.createElement('div');
  div.className = 'vcard';
  div.append(svg, list);
  return { div, worst, notes: [...list.querySelectorAll('li:not(.clean)')].map((li) => li.textContent!.replace(/^\d+: /, '')) };
}

let pending = 0;
function schedule() { cancelAnimationFrame(pending); pending = requestAnimationFrame(() => void render()); }

async function render() {
  const list = await refs();
  const rand = mulberry32(seed);
  const tally = { ok: 0, close: 0, wrong: 0 };
  const notes = new Map<string, number>();
  const cards = list.flatMap((ref) => Array.from({ length: values.count! }, () => {
    const c = card(ref, rand);
    tally[c.worst]++;
    for (const n of c.notes) notes.set(n.replace(/\d+/g, 'N'), (notes.get(n.replace(/\d+/g, 'N')) ?? 0) + 1);
    return c.div;
  }));
  $('#grid').replaceChildren(...cards);
  const total = cards.length;
  const pct = (n: number) => `${Math.round((100 * n) / Math.max(total, 1))}%`;
  const top = [...notes].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([n, c]) => `${n} ×${c}`).join(' · ');
  $('#summary').innerHTML = `<b>${pct(tally.ok)}</b> no notes · <b>${pct(tally.close)}</b> a gentle note · ` +
    `<b>${pct(tally.wrong)}</b> marked wrong, of ${total} attempts${top ? ` — most common: ${top}` : ''}`;
}

for (const b of document.querySelectorAll<HTMLButtonElement>('[data-preset]')) {
  b.addEventListener('click', () => { Object.assign(values, PRESETS[b.dataset.preset!]); sync(); schedule(); });
}
$('#reshuffle').addEventListener('click', () => { seed++; schedule(); });
$('#chars-form').addEventListener('submit', (e) => { e.preventDefault(); schedule(); });
sync();
schedule();
