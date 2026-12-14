// Vibration where the browser supports it (Android). A no-op elsewhere.
import type { Severity } from '../grader/index';

const PATTERNS: Record<Severity, number | number[]> = { ok: 10, close: 20, wrong: [30, 40, 30] };

export function buzz(severity: Severity): void {
  try {
    if (typeof navigator.vibrate === 'function') navigator.vibrate(PATTERNS[severity]);
  } catch {
    // Some browsers throw when vibration is blocked; feedback still shows on screen.
  }
}
