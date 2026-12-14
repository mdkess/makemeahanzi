// Synthetic handwriting generated from reference medians, for testing the grader without a human.
import { angleOf, pointAt, polylineLength, resample } from '../grader/geometry';
import type { Point, TimedPoint } from '../grader/types';

export interface WriteOptions { wobble?: number; overshoot?: number; points?: number; msPerPoint?: number }

const DENSE = 240;

/**
 * A plausible hand-drawn version of `median`: smooth sideways wobble (up to `wobble` units), each end
 * over- or undershot by up to `overshoot` units along the stroke, resampled to `points` timed points.
 */
export function writeStroke(median: Point[], rand: () => number, opts: WriteOptions = {}): TimedPoint[] {
  const { wobble = 10, overshoot = 12, points = 40, msPerPoint = 8 } = opts;
  const total = polylineLength(median);
  if (median.length < 2 || total === 0) {
    return Array.from({ length: points }, (_, i) => ({ ...median[0]!, t: i * msPerPoint }));
  }
  const startShift = (rand() * 2 - 1) * overshoot;
  const endShift = (rand() * 2 - 1) * overshoot;
  // Trim or extend each end along its tangent.
  const t0 = Math.max(0, -startShift) / total;
  const t1 = 1 - Math.max(0, -endShift) / total;
  let path = resample(
    [pointAt(median, t0), ...median.filter((_, k) => {
      const at = polylineLength(median.slice(0, k + 1)) / total;
      return at > t0 && at < t1;
    }), pointAt(median, t1)],
    DENSE,
  );
  if (startShift > 0) {
    const a = angleOf(path[1]!, path[0]!);
    path = [{ x: path[0]!.x + startShift * Math.cos(a), y: path[0]!.y + startShift * Math.sin(a) }, ...path];
  }
  if (endShift > 0) {
    const n = path.length;
    const a = angleOf(path[n - 2]!, path[n - 1]!);
    path = [...path, { x: path[n - 1]!.x + endShift * Math.cos(a), y: path[n - 1]!.y + endShift * Math.sin(a) }];
  }
  path = resample(path, DENSE);
  // Low-frequency sideways wobble: two sines with random amplitude, frequency and phase.
  const waves = [0, 1].map(() => ({
    amp: wobble * (0.3 + 0.7 * rand()) / 2, freq: 0.5 + 2 * rand(), phase: rand() * 2 * Math.PI,
  }));
  const wobbled = path.map((p, i) => {
    const prev = path[Math.max(0, i - 1)]!, next = path[Math.min(path.length - 1, i + 1)]!;
    const a = angleOf(prev, next) + Math.PI / 2;
    const s = i / (path.length - 1);
    const off = waves.reduce((sum, w) => sum + w.amp * Math.sin(2 * Math.PI * w.freq * s + w.phase), 0);
    return { x: p.x + off * Math.cos(a), y: p.y + off * Math.sin(a) };
  });
  return resample(wobbled, points).map((p, i) => ({ x: p.x, y: p.y, t: i * msPerPoint }));
}
