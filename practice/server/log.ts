// Dev-server endpoint that keeps a log of everything written on the practice page, one JSON line per event,
// in logs/<local date>.jsonl. Events tagged "e2e" (from the browser tests) go to logs/e2e.jsonl instead.
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';

/** Larger bodies are refused; a long character's worth of strokes is well under this. */
const MAX_BODY_BYTES = 2_000_000;

const pad = (n: number) => String(n).padStart(2, '0');

/** Appends one event (a JSON object, as text) to the right log file. Returns false, writing nothing, for anything else. */
export function appendLog(dir: string, body: string, now: Date = new Date()): boolean {
  let event: unknown;
  try { event = JSON.parse(body); } catch { return false; }
  if (event === null || typeof event !== 'object' || Array.isArray(event)) return false;
  const e = event as Record<string, unknown>;
  const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  mkdirSync(dir, { recursive: true });
  appendFileSync(join(dir, e.tag === 'e2e' ? 'e2e.jsonl' : `${day}.jsonl`), `${JSON.stringify({ loggedAt: now.toISOString(), ...e })}\n`);
  return true;
}

/** Serves POST /api/log on the dev server. */
export function logPlugin(dir: string): Plugin {
  return {
    name: 'practice-log',
    configureServer(server) {
      server.middlewares.use('/api/log', (req, res) => {
        if (req.method !== 'POST') { res.statusCode = 405; res.end(); return; }
        const chunks: Buffer[] = [];
        let size = 0;
        req.on('data', (c: Buffer) => {
          size += c.length;
          if (size > MAX_BODY_BYTES) { res.statusCode = 413; res.end(); req.destroy(); } else chunks.push(c);
        });
        req.on('end', () => {
          if (res.writableEnded) return;
          res.statusCode = appendLog(dir, Buffer.concat(chunks).toString('utf8')) ? 204 : 400;
          res.end();
        });
      });
    },
  };
}
