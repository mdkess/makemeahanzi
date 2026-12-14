// Loads characters, the random pool, and the local list of flagged characters.
import { prepareReference, type Reference } from '../grader/index';

const FLAGS_KEY = 'practice.flags';

let charactersPromise: Promise<Set<string>> | null = null;
let poolPromise: Promise<string[]> | null = null;

const fetchJson = async <T>(url: string): Promise<T> => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return (await res.json()) as T;
};

function characters(): Promise<Set<string>> {
  charactersPromise ??= fetchJson<string[]>('/data/characters.json').then((list) => new Set(list));
  return charactersPromise;
}

function pool(): Promise<string[]> {
  poolPromise ??= fetchJson<string[]>('/data/pool.json');
  return poolPromise;
}

/** The prepared reference for exactly one character in the dataset, or null for anything else. */
export async function loadCharacter(input: string): Promise<Reference | null> {
  const chars = [...input.trim()];
  if (chars.length !== 1) return null;
  const ch = chars[0]!;
  if (!(await characters()).has(ch)) return null;
  return prepareReference(await fetchJson(`/data/chars/${ch.codePointAt(0)}.json`));
}

export async function randomCharacter(): Promise<string> {
  const flags = flagged();
  const candidates = (await pool()).filter((c) => !flags.has(c));
  return candidates[Math.floor(Math.random() * candidates.length)] ?? '人';
}

interface FlagEntry { character: string; note: string; at: string }

function readFlags(): FlagEntry[] {
  try {
    const raw = localStorage.getItem(FLAGS_KEY);
    return raw ? (JSON.parse(raw) as FlagEntry[]) : [];
  } catch {
    return [];
  }
}

export function flagged(): Set<string> {
  return new Set(readFlags().map((f) => f.character));
}

export function flag(character: string, note: string): void {
  try {
    localStorage.setItem(FLAGS_KEY, JSON.stringify([...readFlags(), { character, note, at: new Date().toISOString() }]));
  } catch {
    // Storage unavailable (private mode): flagging is a convenience, so carry on.
  }
}
