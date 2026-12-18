// The tuning panel: every check's raw numbers and the thresholds they were judged against, the inferred
// frame, and labels (per stroke and for the whole character) the learner can correct before saving.
import { thresholds, type CheckResult, type Frame, type Severity } from '../grader/index';

export interface DebugView {
  /** One group per stroke shown: Guided shows the last stroke, Free shows every stroke. */
  groups: { title: string; checks: CheckResult[] }[];
  frame: Frame;
  frameTrusted: boolean;
  strictness: number;
  strokes: { grader: Severity; label: Severity; message: string }[];
  character: { grader: Severity; label: Severity } | null;
}

export interface DebugHandlers { onLabel(i: number, s: Severity): void; onCharacterLabel(s: Severity): void }

const SEVERITIES: Severity[] = ['ok', 'close', 'wrong'];
const fmt = (n: number) => (Math.abs(n) >= 10 ? n.toFixed(0) : n.toFixed(2));
const options = (selected: Severity) => SEVERITIES.map((v) => `<option${v === selected ? ' selected' : ''}>${v}</option>`).join('');

function checkTable(checks: CheckResult[]): string {
  const rows = checks.map((c) => {
    const detail = Object.entries(c.detail ?? {}).map(([k, v]) => `${k}=${fmt(v)}`).join(' ');
    return `<tr class="sev-${c.severity}"><td>${c.check}</td><td>${c.role}</td><td>${c.severity}</td><td>${fmt(c.score)}</td>` +
      `<td>${detail}</td><td>${c.feedback?.text ?? ''}</td></tr>`;
  }).join('');
  return `<table><tr><th>check</th><th>role</th><th>verdict</th><th>score</th><th>detail</th><th>message</th></tr>${rows}</table>`;
}

function thresholdLine(strictness: number): string {
  const T = thresholds(strictness);
  return Object.entries(T).map(([k, v]) => `${k}=${Array.isArray(v) ? v.map(fmt).join('–') : fmt(v as number)}`).join(' ');
}

export function renderDebug(section: HTMLElement, view: DebugView, handlers: DebugHandlers): void {
  const f = view.frame;
  section.innerHTML =
    view.groups.map((gr) => `<h4>${gr.title}</h4>${checkTable(gr.checks)}`).join('') +
    `<h4>Frame</h4><div>a=${fmt(f.a)} b=${fmt(f.b)} c=${fmt(f.c)} d=${fmt(f.d)} tx=${fmt(f.tx)} ty=${fmt(f.ty)} ${view.frameTrusted ? 'trusted' : 'provisional'}</div>` +
    `<h4>Thresholds at strictness ${fmt(view.strictness)}</h4><div>threshold: ${thresholdLine(view.strictness)}</div>` +
    `<h4>Labels (correct them before Save attempt)</h4><table>${view.strokes.map((s, i) =>
      `<tr><td>${i + 1}</td><td class="sev-${s.grader}">grader: ${s.grader}</td><td><select data-i="${i}">${
        options(s.label)}</select></td><td>${s.message}</td></tr>`).join('')}` +
    (view.character
      ? `<tr><td>all</td><td class="sev-${view.character.grader}">character: ${view.character.grader}</td>` +
        `<td><select data-character>${options(view.character.label)}</select></td><td></td></tr>`
      : '') + '</table>';
  section.querySelectorAll<HTMLSelectElement>('select[data-i]').forEach((sel) => {
    sel.addEventListener('change', () => handlers.onLabel(Number(sel.dataset.i), sel.value as Severity));
  });
  section.querySelector<HTMLSelectElement>('select[data-character]')?.addEventListener('change', (e) => {
    handlers.onCharacterLabel((e.target as HTMLSelectElement).value as Severity);
  });
}
