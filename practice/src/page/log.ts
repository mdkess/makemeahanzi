// Sends practice events to the dev server's log (server/log.ts), so real writing can be studied later.
// Logging never gets in the way: failures are ignored, and nothing waits for it.
import type { Frame, StrokeGrade, TimedPoint } from '../grader/index';

const session = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
/** The browser tests load the page with ?e2e so their events stay out of the real log. */
const tag = new URLSearchParams(location.search).has('e2e') ? 'e2e' : undefined;
let seq = 0;

const r1 = (v: number) => Math.round(v * 10) / 10;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** Points rounded to 0.1 box unit and 0.1 ms, relative to the stroke's first point in time. */
export function compactPoints(points: TimedPoint[]): TimedPoint[] {
  const t0 = points[0]?.t ?? 0;
  return points.map((p) => ({ x: r1(p.x), y: r1(p.y), t: r1(p.t - t0) }));
}

export function compactGrade(g: StrokeGrade | null) {
  if (!g) return null;
  return {
    refIndex: g.refIndex, severity: g.severity, messageId: g.feedback?.id ?? null, text: g.feedback?.text ?? null,
    checks: g.checks.map((c) => ({ check: c.check, role: c.role, severity: c.severity, score: r1(c.score * 100) / 100, id: c.feedback?.id ?? null, detail: c.detail })),
  };
}

export const compactFrame = (f: Frame) => ({
  a: r3(f.a), b: r3(f.b), c: r3(f.c), d: r3(f.d), tx: r1(f.tx), ty: r1(f.ty),
});

export function logEvent(type: string, data: Record<string, unknown> = {}): void {
  const body = JSON.stringify({
    type, session, seq: seq++, at: new Date().toISOString(), viewport: [innerWidth, innerHeight],
    ...(seq === 1 ? { userAgent: navigator.userAgent } : {}), ...(tag ? { tag } : {}), ...data,
  });
  try {
    void fetch('/api/log', {
      method: 'POST', body, headers: { 'content-type': 'application/json' }, keepalive: body.length < 60_000,
    }).catch(() => {});
  } catch { /* logging must never break practice */ }
}
