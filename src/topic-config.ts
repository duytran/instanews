import { isRecord } from '../shared/util.ts';
import { validateEntries } from './watch.ts';
import type { WatchInput } from '../shared/types.ts';

export const MAX_SOURCES = 12;
const MAX_NAME = 40;
const MAX_FOCUS = 200;

/** One Topic as the owner saves it, after `validateTopics`. */
export interface TopicInput {
  id: number | null;
  name: string;
  focus: string;
  sources: { name: string; url: string }[];
  watch: WatchInput[];
}

export type ValidatedTopics = { ok: true; topics: TopicInput[] } | { ok: false; error: string };

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });
const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** Checks the owner's Topic edits and returns them cleaned. Feed URLs are checked for shape, not fetched. */
export function validateTopics(input: unknown, maxTopics: number): ValidatedTopics {
  if (!Array.isArray(input) || input.length === 0) return fail('add at least one topic');
  if (input.length > maxTopics) return fail(`at most ${maxTopics} topics`);
  const names = new Set<string>();
  const topics: TopicInput[] = [];
  for (const raw of input as unknown[]) {
    const t: Record<string, unknown> = isRecord(raw) ? raw : {};
    const name = text(t.name);
    if (name.length < 1 || name.length > MAX_NAME) return fail(`each topic needs a name of 1-${MAX_NAME} characters`);
    if (names.has(name.toLowerCase())) return fail(`duplicate topic: ${name}`);
    names.add(name.toLowerCase());
    const focus = text(t.focus);
    if (focus.length > MAX_FOCUS) return fail(`a topic's focus can be at most ${MAX_FOCUS} characters`);
    const id = typeof t.id === 'number' && Number.isInteger(t.id) ? t.id : null;

    const rawSources: unknown[] = Array.isArray(t.sources) ? t.sources : [];
    if (rawSources.length > MAX_SOURCES) return fail(`at most ${MAX_SOURCES} feeds per topic`);
    const seen = new Set<string>();
    const sources: TopicInput['sources'] = [];
    for (const s of rawSources) {
      const rec: Record<string, unknown> = isRecord(s) ? s : {};
      const address = text(rec.url);
      let host: string;
      try {
        const u = new URL(address);
        if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('protocol');
        host = u.hostname;
      } catch { return fail(`not a web address: ${address || '(empty)'}`); }
      const sourceName = text(rec.name) || host;
      if (sourceName.length > MAX_NAME || sourceName.includes(',')) {
        return fail(`feed names must be 1-${MAX_NAME} characters without commas`);
      }
      if (seen.has(address)) continue;
      seen.add(address);
      sources.push({ name: sourceName, url: address });
    }
    if (id === null && sources.length === 0) return fail(`topic ${name} needs at least one feed`);

    let watch: WatchInput[] = [];
    if (Array.isArray(t.watch) && t.watch.length) {
      const checked = validateEntries(t.watch);
      if (!checked.ok) return fail(checked.error);
      watch = checked.entries;
    }
    topics.push({ id, name, focus, sources, watch });
  }
  return { ok: true, topics };
}
