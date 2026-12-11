import { fetchHead, fetchText, parseFeed, parseKev, type FeedItem } from './feeds.ts';
import { canonicalUrl, titleKey } from './dedupe.ts';
import { markCollected, nextSource } from './topics.ts';
import { loadWatch } from './watch-store.ts';
import { compileWatch } from './watch.ts';
import { errorMessage } from '../shared/util.ts';

const WINDOW_DAYS = 3;
const MAX_PER_SOURCE = 30;

export interface CollectReport {
  source: string;
  topic: string;
  added: number;
  error: string | null;
}

interface KeyRow { id: number; title_key: string; source: string; also_in: string | null }

/**
 * Stores Articles under a Topic. A story already stored for the Topic under the same normalized title is
 * not stored again: the new Source is added to its `also_in` instead. Returns how many were new.
 */
async function storeItems(env: Env, topicId: number, items: FeedItem[]): Promise<number> {
  if (!items.length) return 0;
  const match = compileWatch(await loadWatch(env, topicId));
  const rows = items.map((it) => ({ ...it, url: canonicalUrl(it.url), key: titleKey(it.title) }));
  const keys = [...new Set(rows.map((r) => r.key))];
  const { results } = await env.DB.prepare(
    `SELECT id, title_key, source, also_in FROM items WHERE topic_id = ? AND title_key IN (${keys.map(() => '?').join(',')})`)
    .bind(topicId, ...keys).all<KeyRow>();
  const known = new Map(results.map((r) => [r.title_key, r]));
  const now = new Date().toISOString();
  const insert = env.DB.prepare(
    `INSERT OR IGNORE INTO items (url, title, source, published, fetched_at, raw, watch_hit, topic_id, title_key)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const setAlso = env.DB.prepare('UPDATE items SET also_in = ? WHERE id = ?');
  const statements: D1PreparedStatement[] = [];
  let added = 0;
  for (const r of rows) {
    const hit = known.get(r.key);
    if (hit) {
      const also = hit.also_in ? hit.also_in.split(',') : [];
      if (hit.id !== -1 && hit.source !== r.source && !also.includes(r.source)) {
        also.push(r.source);
        hit.also_in = also.join(',');
        statements.push(setAlso.bind(hit.also_in, hit.id));
      }
      continue;
    }
    known.set(r.key, { id: -1, title_key: r.key, source: r.source, also_in: null });
    statements.push(insert.bind(r.url, r.title, r.source, r.published, now, r.raw,
      match(`${r.title} ${r.raw}`), topicId, r.key));
    added++;
  }
  if (statements.length) await env.DB.batch(statements);
  return added;
}

/** Collects the next Source not yet collected on `day`. Returns null when every Source is done. */
export async function collectNext(env: Env, day: string): Promise<CollectReport | null> {
  const src = await nextSource(env, day);
  if (!src) return null;
  const since = new Date(Date.now() - WINDOW_DAYS * 864e5).toISOString();
  let added = 0;
  let error: string | null = null;
  try {
    const items = src.kind === 'cisa'
      ? parseKev(await fetchHead(src.url, 120_000), since)
      : parseFeed(await fetchText(src.url), src.name)
        .filter((it) => !it.published || it.published >= since)
        .slice(0, MAX_PER_SOURCE);
    added = await storeItems(env, src.topic.id, items);
    await markCollected(env, src.id, day, true);
  } catch (e) {
    error = errorMessage(e);
    console.log(error);
    await markCollected(env, src.id, day, false);
  }
  return { source: src.name, topic: src.topic.name, added, error };
}
