// The learner's frame: where and how large they are writing, as a map from reference to learner space.
import { bbox, resample } from './geometry';
import type { Frame, Point } from './types';

export const IDENTITY: Frame = { scale: 1, tx: 0, ty: 0 };
const FIT_POINTS = 16;

export const toUser = (f: Frame, p: Point): Point => ({ x: f.scale * p.x + f.tx, y: f.scale * p.y + f.ty });
export const toRef = (f: Frame, p: Point): Point => ({ x: (p.x - f.tx) / f.scale, y: (p.y - f.ty) / f.scale });

export function mapStroke<T extends Point>(f: Frame, pts: T[], dir: 'toRef' | 'toUser'): T[] {
  const map = dir === 'toRef' ? toRef : toUser;
  return pts.map((p) => ({ ...p, ...map(f, p) }));
}

/** Least-squares uniform scale + translation taking each `ref` stroke onto its `user` stroke. */
export function fitFrame(pairs: { ref: Point[]; user: Point[] }[]): Frame {
  const rs: Point[] = [], us: Point[] = [];
  for (const { ref, user } of pairs) {
    if (ref.length === 0 || user.length === 0) continue;
    rs.push(...resample(ref, FIT_POINTS));
    us.push(...resample(user, FIT_POINTS));
  }
  if (rs.length === 0) return IDENTITY;
  const n = rs.length;
  const rc = { x: rs.reduce((s, p) => s + p.x, 0) / n, y: rs.reduce((s, p) => s + p.y, 0) / n };
  const uc = { x: us.reduce((s, p) => s + p.x, 0) / n, y: us.reduce((s, p) => s + p.y, 0) / n };
  let num = 0, den = 0;
  for (let i = 0; i < n; i++) {
    const dr = { x: rs[i]!.x - rc.x, y: rs[i]!.y - rc.y };
    const du = { x: us[i]!.x - uc.x, y: us[i]!.y - uc.y };
    num += dr.x * du.x + dr.y * du.y;
    den += dr.x * dr.x + dr.y * dr.y;
  }
  const scale = den === 0 || num <= 0 ? 1 : num / den;
  return { scale, tx: uc.x - scale * rc.x, ty: uc.y - scale * rc.y };
}

/** Maps the reference bounding box's center onto the user's, scaled by the ratio of their diagonals. */
export function bboxFrame(ref: Point[][], user: Point[][]): Frame {
  const rb = bbox(ref.flat()), ub = bbox(user.flat());
  const rd = Math.hypot(rb.maxX - rb.minX, rb.maxY - rb.minY);
  const ud = Math.hypot(ub.maxX - ub.minX, ub.maxY - ub.minY);
  if (!isFinite(rd) || !isFinite(ud) || rd === 0 || ud === 0) return IDENTITY;
  const scale = ud / rd;
  const rc = { x: (rb.minX + rb.maxX) / 2, y: (rb.minY + rb.maxY) / 2 };
  const uc = { x: (ub.minX + ub.maxX) / 2, y: (ub.minY + ub.maxY) / 2 };
  return { scale, tx: uc.x - scale * rc.x, ty: uc.y - scale * rc.y };
}
