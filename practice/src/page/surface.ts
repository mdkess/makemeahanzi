// Pointer input on the writing surface: one pointer at a time, points in box units.
import type { TimedPoint } from '../grader/index';
import { inkPath } from './render';

export interface SurfaceHandlers {
  /** Called when a stroke ends (pen up, cancel, or leaving the surface), with its path element. */
  onStroke(points: TimedPoint[], path: SVGPathElement, info: { pointerType: string; ended: string }): void;
  /** Return false to ignore new strokes (e.g. after a character is finished). */
  canDraw(): boolean;
}

export function attachSurface(svg: SVGSVGElement, ink: SVGGElement, handlers: SurfaceHandlers): void {
  let active: number | null = null;
  let points: TimedPoint[] = [];
  let path: SVGPathElement | null = null;
  let pointerType = '';

  const toBox = (e: PointerEvent): TimedPoint => {
    const m = svg.getScreenCTM();
    if (!m) return { x: 0, y: 0, t: e.timeStamp };
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return { x: p.x, y: p.y, t: e.timeStamp };
  };

  const end = (e: PointerEvent) => {
    if (e.pointerId !== active || !path) return;
    const done = path;
    const pts = points;
    active = null; points = []; path = null;
    if (pts.length > 0) handlers.onStroke(pts, done, { pointerType, ended: e.type });
    else done.remove();
  };

  svg.addEventListener('pointerdown', (e) => {
    if (active !== null || !handlers.canDraw()) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    active = e.pointerId;
    pointerType = e.pointerType;
    points = [toBox(e)];
    path = inkPath(points);
    path.classList.add('live');
    ink.append(path);
  });

  svg.addEventListener('pointermove', (e) => {
    if (e.pointerId !== active || !path) return;
    const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
    for (const c of events.length ? events : [e]) points.push(toBox(c));
    path.setAttribute('d', inkPath(points).getAttribute('d')!);
  });

  svg.addEventListener('pointerup', end);
  svg.addEventListener('pointercancel', end);
  svg.addEventListener('pointerleave', end);
}
