// Drawing on the writing surface. Everything is in box units (the SVG viewBox is 0 0 1024 1024).
import { polylineLength } from '../grader/geometry';
import type { Feedback, Frame, Point, Reference, Severity } from '../grader/index';

const NS = 'http://www.w3.org/2000/svg';
const FADE_MS = 700;
const HINT_DRAW_MS = 700;
const HINT_HOLD_MS = 1000;

export function svgEl<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

export function pathD(points: Point[]): string {
  if (points.length === 0) return '';
  const [first, ...rest] = points;
  // A tap still shows as a dot: a zero-length segment with round caps.
  const tail = rest.length ? rest : [first!];
  return `M${first!.x.toFixed(1)} ${first!.y.toFixed(1)}` + tail.map((p) => `L${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('');
}

export function inkPath(points: Point[]): SVGPathElement {
  return svgEl('path', { d: pathD(points) });
}

export function setSeverity(path: SVGPathElement, severity: Severity): void {
  path.classList.remove('live', 'ok', 'close', 'wrong');
  path.classList.add(severity);
}

export function fadeOut(path: SVGPathElement): void {
  path.classList.add('fading');
  setTimeout(() => path.remove(), FADE_MS);
}

export function clear(g: SVGGElement): void {
  g.replaceChildren();
}

/** Notes are centered on their x, kept far enough from the edges that a long note isn't clipped. */
const NOTE_X: [number, number] = [300, 724];
const NOTE_Y: [number, number] = [50, 1000];
const clamp = (v: number, [lo, hi]: [number, number]) => Math.min(Math.max(v, lo), hi);

/** A short note placed just above the point it is about. */
export function showNote(g: SVGGElement, fb: Feedback, anchor: Point | null = fb.anchor): SVGTextElement {
  const at = anchor ? { x: clamp(anchor.x, NOTE_X), y: clamp(anchor.y - 34, NOTE_Y) } : { x: 512, y: 60 };
  const t = svgEl('text', { x: at.x, y: at.y, 'text-anchor': 'middle', class: fb.severity });
  t.textContent = fb.text;
  g.append(t);
  return t;
}

const frameTransform = (f: Frame) => `translate(${f.tx} ${f.ty}) scale(${f.scale}) scale(1 -1) translate(0 -900)`;

/** Reference outlines (font coordinates) placed through `frame`. */
export function drawOutlines(g: SVGGElement, outlines: string[], frame: Frame): void {
  const group = svgEl('g', { transform: frameTransform(frame) });
  for (const d of outlines) group.append(svgEl('path', { d }));
  g.replaceChildren(group);
}

/** Animates the expected stroke in its writing direction, then fades it. */
export function flashHint(g: SVGGElement, points: Point[]): void {
  if (points.length === 0) return;
  const length = Math.max(polylineLength(points), 1);
  const path = svgEl('path', { d: pathD(points), 'stroke-dasharray': `${length} ${length}`, 'stroke-dashoffset': length });
  const dot = svgEl('circle', { cx: points[0]!.x, cy: points[0]!.y, r: 18 });
  g.replaceChildren(path, dot);
  path.animate([{ strokeDashoffset: length }, { strokeDashoffset: 0 }], { duration: HINT_DRAW_MS, fill: 'forwards' });
  setTimeout(() => {
    path.classList.add('gone');
    dot.remove();
    setTimeout(() => path.remove(), 600);
  }, HINT_DRAW_MS + HINT_HOLD_MS);
}

export function showOverlay(g: SVGGElement, ref: Reference, frame: Frame): void {
  drawOutlines(g, ref.outlines, frame);
}
