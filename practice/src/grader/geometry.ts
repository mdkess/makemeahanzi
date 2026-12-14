// Geometry on polylines in box units (y down).
import type { Point } from './types';

export const dist = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);

export function polylineLength(p: Point[]): number {
  let total = 0;
  for (let i = 1; i < p.length; i++) total += dist(p[i - 1]!, p[i]!);
  return total;
}

/** Drops consecutive duplicate points. */
export function dedupe<T extends Point>(p: T[]): T[] {
  const out: T[] = [];
  for (const q of p) {
    const last = out[out.length - 1];
    if (!last || last.x !== q.x || last.y !== q.y) out.push(q);
  }
  return out;
}

/** The point a fraction t (0..1) of the way along the polyline, by arc length. */
export function pointAt(p: Point[], t: number): Point {
  const first = p[0];
  if (!first) throw new Error('pointAt on empty polyline');
  const total = polylineLength(p);
  if (total === 0 || p.length === 1) return { x: first.x, y: first.y };
  let target = Math.min(Math.max(t, 0), 1) * total;
  for (let i = 1; i < p.length; i++) {
    const a = p[i - 1]!, b = p[i]!;
    const seg = dist(a, b);
    if (target <= seg || i === p.length - 1) {
      const u = seg === 0 ? 0 : Math.min(target / seg, 1);
      return { x: a.x + u * (b.x - a.x), y: a.y + u * (b.y - a.y) };
    }
    target -= seg;
  }
  const last = p[p.length - 1]!;
  return { x: last.x, y: last.y };
}

/** n points evenly spaced by arc length. A single point or zero-length input gives n copies of it. */
export function resample(p: Point[], n: number): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < n; i++) out.push(pointAt(p, n === 1 ? 0 : i / (n - 1)));
  return out;
}

/** Direction from a to b, in radians. */
export const angleOf = (a: Point, b: Point): number => Math.atan2(b.y - a.y, b.x - a.x);

export const wrapAngle = (rad: number): number => {
  const r = (rad + Math.PI) % (2 * Math.PI);
  return (r < 0 ? r + 2 * Math.PI : r) - Math.PI;
};

export const toDeg = (rad: number): number => (rad * 180) / Math.PI;

/**
 * Signed turn in degrees going a→b→c. With y pointing down, a positive turn is clockwise on screen
 * (heading right, then turning to head down, is +90).
 */
export const turnDeg = (a: Point, b: Point, c: Point): number => toDeg(wrapAngle(angleOf(b, c) - angleOf(a, b)));

function closestOnSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) return 0;
  return Math.min(Math.max(((p.x - a.x) * dx + (p.y - a.y) * dy) / l2, 0), 1);
}

function segmentsIntersect(a: Point, b: Point, c: Point, d: Point): [number, number] | null {
  const r = { x: b.x - a.x, y: b.y - a.y }, s = { x: d.x - c.x, y: d.y - c.y };
  const denom = r.x * s.y - r.y * s.x;
  if (denom === 0) return null;
  const u = ((c.x - a.x) * s.y - (c.y - a.y) * s.x) / denom;
  const v = ((c.x - a.x) * r.y - (c.y - a.y) * r.x) / denom;
  return u >= 0 && u <= 1 && v >= 0 && v <= 1 ? [u, v] : null;
}

/** Exact closest approach between two polylines; ta/tb are fractions of each polyline's length. */
export function closestApproach(a: Point[], b: Point[]): { dist: number; ta: number; tb: number } {
  const la = polylineLength(a), lb = polylineLength(b);
  let best = { dist: Infinity, ta: 0, tb: 0 };
  let accA = 0;
  const segsA = a.length === 1 ? [[a[0]!, a[0]!]] : a.slice(1).map((q, i) => [a[i]!, q]);
  const segsB = b.length === 1 ? [[b[0]!, b[0]!]] : b.slice(1).map((q, i) => [b[i]!, q]);
  for (const [a0, a1] of segsA as [Point, Point][]) {
    const sa = dist(a0, a1);
    let accB = 0;
    for (const [b0, b1] of segsB as [Point, Point][]) {
      const sb = dist(b0, b1);
      const hit = segmentsIntersect(a0, a1, b0, b1);
      const candidates: [number, number][] = hit ? [hit] : [];
      // Endpoint-to-segment distances cover every non-intersecting case.
      candidates.push([0, closestOnSegment(a0, b0, b1)], [1, closestOnSegment(a1, b0, b1)]);
      candidates.push([closestOnSegment(b0, a0, a1), 0], [closestOnSegment(b1, a0, a1), 1]);
      for (const [u, v] of candidates) {
        const pa = { x: a0.x + u * (a1.x - a0.x), y: a0.y + u * (a1.y - a0.y) };
        const pb = { x: b0.x + v * (b1.x - b0.x), y: b0.y + v * (b1.y - b0.y) };
        const d = dist(pa, pb);
        if (d < best.dist - 1e-9) {
          best = {
            dist: d,
            ta: la === 0 ? 0 : (accA + u * sa) / la,
            tb: lb === 0 ? 0 : (accB + v * sb) / lb,
          };
        }
      }
      accB += sb;
    }
    accA += sa;
  }
  return best;
}

/** Discrete Fréchet distance. */
export function frechet(a: Point[], b: Point[]): number {
  const n = a.length, m = b.length;
  if (n === 0 || m === 0) return Infinity;
  const ca = new Float64Array(n * m);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < m; j++) {
      const d = dist(a[i]!, b[j]!);
      let prev: number;
      if (i === 0 && j === 0) prev = 0;
      else if (i === 0) prev = ca[j - 1]!;
      else if (j === 0) prev = ca[(i - 1) * m]!;
      else prev = Math.min(ca[(i - 1) * m + j]!, ca[(i - 1) * m + j - 1]!, ca[i * m + j - 1]!);
      ca[i * m + j] = Math.max(prev, d);
    }
  }
  return ca[n * m - 1]!;
}

const ALIGN_POINTS = 32;

/** Mean distance between corresponding points after resampling both curves to 32 points. */
export function meanAligned(a: Point[], b: Point[]): number {
  const ra = resample(a, ALIGN_POINTS), rb = resample(b, ALIGN_POINTS);
  let total = 0;
  for (let i = 0; i < ALIGN_POINTS; i++) total += dist(ra[i]!, rb[i]!);
  return total / ALIGN_POINTS;
}

/** Resample to 32 points, move the centroid to the origin, and scale to RMS radius 1. */
export function normalizeCurve(p: Point[]): Point[] {
  const r = resample(p, ALIGN_POINTS);
  const cx = r.reduce((s, q) => s + q.x, 0) / r.length;
  const cy = r.reduce((s, q) => s + q.y, 0) / r.length;
  const centered = r.map((q) => ({ x: q.x - cx, y: q.y - cy }));
  const rms = Math.sqrt(centered.reduce((s, q) => s + q.x * q.x + q.y * q.y, 0) / centered.length);
  return rms === 0 ? centered : centered.map((q) => ({ x: q.x / rms, y: q.y / rms }));
}

export function bbox(points: Point[]): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x); minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y);
  }
  return { minX, minY, maxX, maxY };
}
