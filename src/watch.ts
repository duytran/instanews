// The Watch list: entries of { name, aliases }. An Article matches an entry when any alias
// appears in its title or Excerpt as a whole word (case-insensitive). `php` does not match `phpunit`.
import { isRecord } from '../shared/util.ts';

export const MAX_ENTRIES = 30;
export const MAX_ALIASES = 10;
export const MAX_LEN = 40;

/** An entry as the owner enters it. */
export interface WatchInput {
  name: string;
  aliases: string[];
}

/** An entry as stored; `id` is null while the list is still the WATCH_KEYWORDS default. */
export interface WatchEntry extends WatchInput {
  id: number | null;
}

export type Validated = { ok: true; entries: WatchInput[] } | { ok: false; error: string };

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Builds each entry's regex once. Returns text -> matching entry names joined by "," (or null). */
export function compileWatch(entries: readonly WatchInput[]): (text: string) => string | null {
  const compiled = entries.map((e) => ({
    name: e.name,
    re: new RegExp(`(^|[^a-z0-9])(?:${e.aliases.map(escapeRegExp).join('|')})(?=[^a-z0-9]|$)`, 'i'),
  }));
  return (text) => {
    const hits = compiled.filter((c) => c.re.test(text)).map((c) => c.name);
    return hits.length ? hits.join(',') : null;
  };
}

export function matchWatch(entries: readonly WatchInput[], text: string): string | null {
  return compileWatch(entries)(text);
}

/** First-run default: one entry per keyword of the WATCH_KEYWORDS var. */
export function entriesFromKeywords(csv: string | undefined): WatchEntry[] {
  const seen = new Set<string>();
  const entries: WatchEntry[] = [];
  for (const raw of String(csv || '').split(',')) {
    const name = raw.trim();
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    entries.push({ id: null, name, aliases: [name] });
  }
  return entries.slice(0, MAX_ENTRIES);
}

/** Checks the owner's input. Returns { ok: true, entries } (cleaned) or { ok: false, error }. */
export function validateEntries(input: unknown): Validated {
  if (!Array.isArray(input) || input.length === 0) return { ok: false, error: 'add at least one entry' };
  if (input.length > MAX_ENTRIES) return { ok: false, error: `at most ${MAX_ENTRIES} entries` };
  const seen = new Set<string>();
  const entries: WatchInput[] = [];
  for (const raw of input as unknown[]) {
    const rec: Record<string, unknown> = isRecord(raw) ? raw : {};
    const name = typeof rec.name === 'string' ? rec.name.trim() : '';
    if (name.length < 1 || name.length > MAX_LEN) return { ok: false, error: `each name must be 1-${MAX_LEN} characters` };
    if (name.includes(',')) return { ok: false, error: 'names cannot contain commas' };
    if (seen.has(name.toLowerCase())) return { ok: false, error: `duplicate name: ${name}` };
    seen.add(name.toLowerCase());
    const list: unknown[] = Array.isArray(rec.aliases) ? rec.aliases : String(rec.aliases ?? '').split(',');
    const aliases = list.map((a) => String(a).trim()).filter(Boolean);
    if (aliases.length > MAX_ALIASES) return { ok: false, error: `at most ${MAX_ALIASES} aliases per entry` };
    if (aliases.some((a) => a.length > MAX_LEN)) return { ok: false, error: `each alias must be 1-${MAX_LEN} characters` };
    if (aliases.some((a) => a.includes(','))) return { ok: false, error: 'aliases cannot contain commas' };
    entries.push({ name, aliases: aliases.length ? aliases : [name] });
  }
  return { ok: true, entries };
}
