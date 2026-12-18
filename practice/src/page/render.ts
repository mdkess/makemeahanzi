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

const NOTE_MARGIN = 12;
const NOTE_MAX_WIDTH = 1024 - 2 * NOTE_MARGIN;
const NOTE_FONT = 40;
const NOTE_Y: [number, number] = [50, 1000];
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

/**
 * A short note placed just above the point it is about. It is measured once drawn: a note too wide for
 * the box shrinks to fit, and every note is shifted sideways so none of it falls outside the box.
 */
export function showNote(g: SVGGElement, fb: Feedback, anchor: Point | null = fb.anchor): SVGTextElement {
  const at = anchor ?? { x: 512, y: 94 };
  const t = svgEl('text', { x: 512, y: clamp(at.y - 34, NOTE_Y[0], NOTE_Y[1]), 'text-anchor': 'middle', class: fb.severity });
  t.textContent = fb.text;
  g.append(t);
  let width = t.getComputedTextLength();
  if (width > NOTE_MAX_WIDTH) {
    t.style.fontSize = `${(NOTE_FONT * NOTE_MAX_WIDTH) / width}px`;
    width = t.getComputedTextLength();
  }
  const half = width / 2 + NOTE_MARGIN;
  t.setAttribute('x', String(clamp(at.x, half, 1024 - half)));
  return t;
}

const frameTransform = (f: Frame) => `translate(${f.tx} ${f.ty}) matrix(${f.a} ${f.c} ${f.b} ${f.d} 0 0) scale(1 -1) translate(0 -900)`;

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

const REPLAY_STROKE_MS = 400;

/**
 * Redraws the learner's strokes one by one in the order they were written, then draws the reference
 * strokes (already placed in the learner's frame) in the correct order, in the hint layer.
 */
export function animateReplay(ink: SVGGElement, hint: SVGGElement, learner: SVGPathElement[], reference: Point[][]): void {
  const draw = (path: SVGPathElement, delay: number) => {
    const length = Math.max(path.getTotalLength(), 1);
    path.style.strokeDasharray = `${length} ${length}`;
    path.style.strokeDashoffset = String(length);
    path.animate([{ strokeDashoffset: length }, { strokeDashoffset: 0 }],
      { duration: REPLAY_STROKE_MS, delay, fill: 'forwards' }).finished
      .then(() => { path.style.strokeDasharray = ''; path.style.strokeDashoffset = ''; })
      .catch(() => {});
  };
  const live = learner.filter((p) => p.isConnected && p.parentNode === ink);
  live.forEach((p, i) => draw(p, i * REPLAY_STROKE_MS));
  const start = live.length * REPLAY_STROKE_MS + 300;
  const refPaths = reference.map((pts) => svgEl('path', { d: pathD(pts) }));
  hint.replaceChildren(...refPaths);
  refPaths.forEach((p, i) => draw(p, start + i * REPLAY_STROKE_MS));
  setTimeout(() => {
    refPaths.forEach((p) => p.classList.add('gone'));
    setTimeout(() => refPaths.forEach((p) => p.remove()), 600);
  }, start + refPaths.length * REPLAY_STROKE_MS + 1200);
}
