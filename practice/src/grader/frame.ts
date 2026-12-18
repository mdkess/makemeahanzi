// The learner's frame: where and how large they are writing, as a map from reference to learner space.
import { bbox, resample } from './geometry';
import type { Frame, Point } from './types';

export const uniformFrame = (scale: number, tx: number, ty: number): Frame => ({ a: scale, b: 0, c: 0, d: scale, tx, ty });
export const IDENTITY: Frame = uniformFrame(1, 0, 0);

/** The linear size of the frame: the square root of its area scale. */
export const frameScale = (f: Frame): number => Math.sqrt(Math.abs(f.a * f.d - f.b * f.c));
const FIT_POINTS = 16;

export const toUser = (f: Frame, p: Point): Point => ({ x: f.a * p.x + f.b * p.y + f.tx, y: f.c * p.x + f.d * p.y + f.ty });
export const toRef = (f: Frame, p: Point): Point => {
  const det = f.a * f.d - f.b * f.c, x = p.x - f.tx, y = p.y - f.ty;
  return { x: (f.d * x - f.b * y) / det, y: (-f.c * x + f.a * y) / det };
};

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
  return uniformFrame(scale, uc.x - scale * rc.x, uc.y - scale * rc.y);
}

const MAX_ROTATION = (12 * Math.PI) / 180, MAX_SHEAR = 0.35, AXIS_LIMIT = 2;
// Each axis scale stays within [1/2, 2] of the frame's mean scale, so the axes' ratio spans [1/4, 4].
// (Read as a bare ratio in [0.5, 2], the 0.6 x 1.5 stretch the reader must accept would be clamped.)
const MIN_RATIO = 1 / (AXIS_LIMIT * AXIS_LIMIT), MAX_RATIO = AXIS_LIMIT * AXIS_LIMIT;
/** The point on the polyline nearest `p`. */
function nearestOn(poly: Point[], p: Point): Point {
  let best = poly[0]!, bd = Infinity;
  for (let i = 0; i + 1 < poly.length; i++) {
    const a = poly[i]!, b = poly[i + 1]!, dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
    const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
    const q = { x: a.x + t * dx, y: a.y + t * dy }, d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d < bd) { bd = d; best = q; }
  }
  return best;
}

const REWEIGHT_ROUNDS = 3, POLISH_STEPS = 20, RESIDUAL_SCALE = 50;

/**
 * Robust affine fit (all six parameters) taking each `ref` stroke onto its `user` stroke: weighted least squares,
 * reweighted so a stroke far out of place hardly counts, then clamped to what a reader still accepts
 * (rotation, axis ratio, shear). Never returns a singular matrix: degenerate input falls back to the uniform fit.
 */
export function fitAffine(pairs: { ref: Point[]; user: Point[] }[]): Frame {
  const groups: { rs: Point[]; us: Point[]; line: Point[]; ends: Point[] }[] = [];
  for (const { ref, user } of pairs) {
    if (ref.length === 0 || user.length === 0) continue;
    groups.push({ rs: resample(ref, FIT_POINTS), us: resample(user, FIT_POINTS), line: resample(user, FIT_POINTS * 4), ends: resample(user, FIT_POINTS) });
  }
  if (groups.length === 0) return IDENTITY;
  const fallback = () => fitFrame(pairs);
  const weights = groups.map(() => 1);

  const solve = (): Frame | null => {
    let sw = 0, sx = 0, sy = 0, sxx = 0, sxy = 0, syy = 0, ux = 0, uy = 0;
    let xu = 0, yu = 0, xv = 0, yv = 0;
    groups.forEach(({ rs, us }, g) => {
      const w = weights[g]!;
      rs.forEach((r, i) => {
        const u = us[i]!;
        sw += w; sx += w * r.x; sy += w * r.y;
        sxx += w * r.x * r.x; sxy += w * r.x * r.y; syy += w * r.y * r.y;
        ux += w * u.x; uy += w * u.y;
        xu += w * r.x * u.x; yu += w * r.y * u.x; xv += w * r.x * u.y; yv += w * r.y * u.y;
      });
    });
    if (!(sw > 0)) return null;
    // Centre both sides, leaving a 2x2 system for the matrix.
    const mx = sx / sw, my = sy / sw, nx = ux / sw, ny = uy / sw;
    const cxx = sxx - sw * mx * mx, cxy = sxy - sw * mx * my, cyy = syy - sw * my * my;
    const det = cxx * cyy - cxy * cxy;
    if (!(det > 1e-9 * (cxx * cyy + 1e-12)) || !(cxx > 0) || !(cyy > 0)) return null;
    const bxu = xu - sw * mx * nx, byu = yu - sw * my * nx, bxv = xv - sw * mx * ny, byv = yv - sw * my * ny;
    const a = (bxu * cyy - byu * cxy) / det, b = (byu * cxx - bxu * cxy) / det;
    const c = (bxv * cyy - byv * cxy) / det, d = (byv * cxx - bxv * cxy) / det;
    return { a, b, c, d, tx: nx - a * mx - b * my, ty: ny - c * mx - d * my };
  };

  let f = solve();
  if (!f) return fallback();
  const scaleOf = (fit: Frame) => Math.max(frameScale(fit), 1e-6);
  // Round by round, weigh each stroke by how far it sits from where the fit puts it, then refit.
  for (let round = 0; round < REWEIGHT_ROUNDS; round++) {
    const scale = scaleOf(f);
    groups.forEach(({ rs, us }, g) => {
      const sum = rs.reduce((acc, r, i) => { const p = toUser(f!, r); return acc + Math.hypot(p.x - us[i]!.x, p.y - us[i]!.y); }, 0);
      weights[g] = 1 / (1 + (sum / rs.length / scale / RESIDUAL_SCALE) ** 2);
    });
    const next = solve();
    if (!next) break;
    f = next;
  }
  // A stretch moves points along a curved stroke unevenly, so pairing by length drifts. Polish: pair each ref
  // point with the nearest point of its user stroke under the fit, with the weights fixed.
  for (let step = 0; step < POLISH_STEPS; step++) {
    groups.forEach(({ rs, us, line }) => rs.forEach((r, i) => { us[i] = nearestOn(line, toUser(f!, r)); }));
    const next = solve();
    if (!next) break;
    f = next;
  }

  // M = Rotation(theta) * [[p, q], [0, s]]
  const p = Math.hypot(f.a, f.c), det = f.a * f.d - f.b * f.c;
  if (!(p > 1e-6) || !(det > 1e-9 * p * p)) return fallback();
  const s = det / p;
  let theta = Math.atan2(f.c, f.a), shear = (f.a * f.b + f.c * f.d) / p / s, ratio = p / s;
  const area = Math.sqrt(p * s);
  const clampedTheta = Math.max(-MAX_ROTATION, Math.min(MAX_ROTATION, theta));
  const clampedShear = Math.max(-MAX_SHEAR, Math.min(MAX_SHEAR, shear));
  const clampedRatio = Math.max(MIN_RATIO, Math.min(MAX_RATIO, ratio));
  if (clampedTheta === theta && clampedShear === shear && clampedRatio === ratio) return f;
  theta = clampedTheta; shear = clampedShear; ratio = clampedRatio;
  const np = area * Math.sqrt(ratio), ns = area / Math.sqrt(ratio);
  const cos = Math.cos(theta), sin = Math.sin(theta);
  const q = shear * ns;
  const a = cos * np, b = cos * q - sin * ns, c = sin * np, d = sin * q + cos * ns;
  // Refit translation with the clamped matrix: weighted centroid of the user's points (spaced by length, as
  // first drawn, not as the polish moved them) minus the matrix times the centroid of ref.
  let sw = 0, rx = 0, ry = 0, ux = 0, uy = 0;
  groups.forEach(({ rs, ends }, g) => rs.forEach((r, i) => {
    const w = weights[g]!;
    sw += w; rx += w * r.x; ry += w * r.y; ux += w * ends[i]!.x; uy += w * ends[i]!.y;
  }));
  rx /= sw; ry /= sw; ux /= sw; uy /= sw;
  return { a, b, c, d, tx: ux - a * rx - b * ry, ty: uy - c * rx - d * ry };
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
  return uniformFrame(scale, uc.x - scale * rc.x, uc.y - scale * rc.y);
}
