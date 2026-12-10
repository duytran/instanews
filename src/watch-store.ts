import { entriesFromKeywords, compileWatch } from './watch.ts';
import type { WatchEntry, WatchInput } from '../shared/types.ts';

export const RECENT_DAYS = 3;

interface WatchRow { id: number; name: string; aliases: string }
interface RecentRow { id: number; title: string; raw: string | null; watch_hit: string | null }

/** The Watch list. Until the owner saves one in the app, it is built from the WATCH_KEYWORDS var. */
export async function loadWatch(env: Env): Promise<WatchEntry[]> {
  const { results } = await env.DB.prepare(
    'SELECT id, name, aliases FROM watch_entries ORDER BY position, id').all<WatchRow>();
  if (!results.length) return entriesFromKeywords(env.WATCH_KEYWORDS);
  return results.map((r) => ({ id: r.id, name: r.name, aliases: r.aliases.split(',') }));
}

/** Replaces the whole list. `entries` must already be validated (see validateEntries). */
export async function saveWatch(env: Env, entries: readonly WatchInput[]): Promise<void> {
  const insert = env.DB.prepare('INSERT INTO watch_entries (name, aliases, position) VALUES (?, ?, ?)');
  await env.DB.batch([
    env.DB.prepare('DELETE FROM watch_entries'),
    ...entries.map((e, i) => insert.bind(e.name, e.aliases.join(','), i)),
  ]);
}

/** Re-checks Articles from the last RECENT_DAYS days against `entries`; returns how many changed. */
export async function rematchRecent(env: Env, entries: readonly WatchInput[]): Promise<number> {
  const since = new Date(Date.now() - RECENT_DAYS * 864e5).toISOString();
  const { results } = await env.DB.prepare(
    'SELECT id, title, raw, watch_hit FROM items WHERE fetched_at >= ?').bind(since).all<RecentRow>();
  const match = compileWatch(entries);
  const changed = results
    .map((r) => ({ id: r.id, hit: match(`${r.title} ${r.raw ?? ''}`), old: r.watch_hit }))
    .filter((c) => c.hit !== c.old);
  if (changed.length) {
    const update = env.DB.prepare('UPDATE items SET watch_hit = ? WHERE id = ?');
    await env.DB.batch(changed.map((c) => update.bind(c.hit, c.id)));
  }
  return changed.length;
}
