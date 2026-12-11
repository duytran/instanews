import { entriesFromKeywords, compileWatch } from './watch.ts';
import type { WatchEntry, WatchInput } from '../shared/types.ts';

export const RECENT_DAYS = 3;

interface WatchRow { id: number; name: string; aliases: string }
interface RecentRow { id: number; title: string; raw: string | null; watch_hit: string | null }

/**
 * A Topic's Watch list. Without `topicId` (the pre-Topics path, removed with the old pipeline) it is the
 * whole table, built from the WATCH_KEYWORDS var until the owner saves one.
 */
export async function loadWatch(env: Env, topicId?: number): Promise<WatchEntry[]> {
  if (topicId !== undefined) {
    const { results } = await env.DB.prepare(
      'SELECT id, name, aliases FROM watch_entries WHERE topic_id = ? ORDER BY position, id')
      .bind(topicId).all<WatchRow>();
    return results.map((r) => ({ id: r.id, name: r.name, aliases: r.aliases.split(',') }));
  }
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

/** Statements that replace one Topic's whole list. `entries` must already be validated. */
export function watchStatements(env: Env, topicId: number, entries: readonly WatchInput[]): D1PreparedStatement[] {
  const insert = env.DB.prepare('INSERT INTO watch_entries (name, aliases, position, topic_id) VALUES (?, ?, ?, ?)');
  return [
    env.DB.prepare('DELETE FROM watch_entries WHERE topic_id = ?').bind(topicId),
    ...entries.map((e, i) => insert.bind(e.name, e.aliases.join(','), i, topicId)),
  ];
}

/**
 * Re-checks Articles from the last RECENT_DAYS days against `entries` (only a Topic's, when `topicId` is
 * given); returns how many changed.
 */
export async function rematchRecent(env: Env, entries: readonly WatchInput[], topicId?: number): Promise<number> {
  const since = new Date(Date.now() - RECENT_DAYS * 864e5).toISOString();
  const { results } = topicId === undefined
    ? await env.DB.prepare('SELECT id, title, raw, watch_hit FROM items WHERE fetched_at >= ?')
      .bind(since).all<RecentRow>()
    : await env.DB.prepare('SELECT id, title, raw, watch_hit FROM items WHERE topic_id = ? AND fetched_at >= ?')
      .bind(topicId, since).all<RecentRow>();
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
