// The font's stroke outlines (graphics.txt SVG paths) as polygons, to tell strokes that really touch in
// the font from strokes that only come close.
import type { Point } from './types';

const FONT_TOP = 900;
const CURVE_STEPS = 8;

/** Flattens an outline path (M, L, Q, C, Z in font coordinates) to a polygon in y-down box units. */
export function outlinePolygon(d: string): Point[] {
  const tokens = d.match(/[A-Za-z]|-?\d*\.?\d+(?:e-?\d+)?/g) ?? [];
  let i = 0;
  const num = () => Number(tokens[i++]);
  const pt = (): Point => { const x = num(); return { x, y: FONT_TOP - num() }; };
  const out: Point[] = [];
  let cur: Point = { x: 0, y: 0 };
  while (i < tokens.length) {
    const cmd = tokens[i++];
    if (cmd === 'M' || cmd === 'L') { cur = pt(); out.push(cur); }
    else if (cmd === 'Q') {
      const c = pt(), e = pt();
      for (let k = 1; k <= CURVE_STEPS; k++) {
        const s = k / CURVE_STEPS, r = 1 - s;
        out.push({ x: r * r * cur.x + 2 * r * s * c.x + s * s * e.x, y: r * r * cur.y + 2 * r * s * c.y + s * s * e.y });
      }
      cur = e;
    } else if (cmd === 'C') {
      const c1 = pt(), c2 = pt(), e = pt();
      for (let k = 1; k <= CURVE_STEPS; k++) {
        const s = k / CURVE_STEPS, r = 1 - s;
        out.push({
          x: r ** 3 * cur.x + 3 * r * r * s * c1.x + 3 * r * s * s * c2.x + s ** 3 * e.x,
          y: r ** 3 * cur.y + 3 * r * r * s * c1.y + 3 * r * s * s * c2.y + s ** 3 * e.y,
        });
      }
      cur = e;
    }
  }
  return out;
}

function inside(p: Point, poly: Point[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!, b = poly[j]!;
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}

function toSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
  const u = l2 ? Math.min(Math.max(((p.x - a.x) * dx + (p.y - a.y) * dy) / l2, 0), 1) : 0;
  return Math.hypot(p.x - a.x - u * dx, p.y - a.y - u * dy);
}

/** The white space between two outlines (box units): 0 when they overlap or touch. */
export function inkGap(a: Point[], b: Point[]): number {
  if (a.some((p) => inside(p, b)) || b.some((p) => inside(p, a))) return 0;
  let best = Infinity;
  for (const p of a) for (let i = 0; i < b.length; i++) best = Math.min(best, toSegment(p, b[i]!, b[(i + 1) % b.length]!));
  for (const p of b) for (let i = 0; i < a.length; i++) best = Math.min(best, toSegment(p, a[i]!, a[(i + 1) % a.length]!));
  return best;
}
