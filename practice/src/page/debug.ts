// The tuning panel: every check's raw numbers for the last stroke, the inferred frame, and per-stroke
// labels the learner can correct before saving an attempt.
import type { CheckResult, Frame, Severity } from '../grader/index';

export interface DebugView {
  checks: CheckResult[];
  frame: Frame;
  frameTrusted: boolean;
  strokes: { grader: Severity; label: Severity; message: string }[];
}

const SEVERITIES: Severity[] = ['ok', 'close', 'wrong'];
const fmt = (n: number) => (Math.abs(n) >= 10 ? n.toFixed(0) : n.toFixed(2));

export function renderDebug(section: HTMLElement, view: DebugView, onLabel: (i: number, s: Severity) => void): void {
  const rows = view.checks.map((c) => {
    const detail = Object.entries(c.detail ?? {}).map(([k, v]) => `${k}=${fmt(v)}`).join(' ');
    return `<tr class="sev-${c.severity}"><td>${c.check}</td><td>${c.severity}</td><td>${fmt(c.score)}</td>` +
      `<td>${detail}</td><td>${c.feedback?.text ?? ''}</td></tr>`;
  }).join('');
  const f = view.frame;
  section.innerHTML =
    `<h4>Last stroke</h4><table><tr><th>check</th><th>verdict</th><th>score</th><th>detail</th><th>message</th></tr>${rows}</table>` +
    `<h4>Frame</h4><div>scale=${fmt(f.scale)} tx=${fmt(f.tx)} ty=${fmt(f.ty)} ${view.frameTrusted ? 'trusted' : 'provisional'}</div>` +
    `<h4>Labels (correct them before Save attempt)</h4><table>${view.strokes.map((s, i) =>
      `<tr><td>${i + 1}</td><td class="sev-${s.grader}">grader: ${s.grader}</td><td><select data-i="${i}">${
        SEVERITIES.map((v) => `<option${v === s.label ? ' selected' : ''}>${v}</option>`).join('')
      }</select></td><td>${s.message}</td></tr>`).join('')}</table>`;
  section.querySelectorAll<HTMLSelectElement>('select[data-i]').forEach((sel) => {
    sel.addEventListener('change', () => onLabel(Number(sel.dataset.i), sel.value as Severity));
  });
}
