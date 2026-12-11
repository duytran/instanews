import { writeDigest, type BriefArticle } from './ai.ts';
import { summarizePending } from './summarize.ts';
import { loadTopics } from './topics.ts';
import { localDay } from './day.ts';
import { rankOf } from '../shared/rank.ts';

const KEEP_DAYS = 30;
const EMPTY_BODY = 'ACT NOW:\nNothing urgent.\nWORTH KNOWING:\n- No new stories in the last 24 hours.';

interface BriefRow extends BriefArticle { url: string }

const itemRank = (r: BriefRow): number => (r.watch_hit ? -1 : rankOf(r.severity));

/** Summarizes what is pending, then writes today's Brief: one section per Topic, most important Topic first. */
export async function buildDigest(env: Env): Promise<{ day: string; count: number }> {
  const { waiting } = await summarizePending(env);
  const day = localDay(env);
  const since = new Date(Date.now() - 30 * 3600e3).toISOString();
  const topics = await loadTopics(env);
  const built = [];
  for (const topic of topics) {
    const { results } = await env.DB.prepare(
      `SELECT id, url, title, source, summary, severity, watch_hit FROM items
       WHERE topic_id = ? AND summary IS NOT NULL AND COALESCE(published, fetched_at) >= ?`)
      .bind(topic.id, since).all<BriefRow>();
    results.sort((a, b) => itemRank(a) - itemRank(b));
    const top = results[0];
    const body = top
      ? await writeDigest(env, results, topic.watch.map((w) => w.name).join(', '), topic)
      : EMPTY_BODY;
    built.push({ topic, body, count: results.length, best: top ? itemRank(top) : 99 });
  }
  built.sort((a, b) => a.best - b.best);
  const count = built.reduce((n, b) => n + b.count, 0);

  const failed = await env.DB.prepare('SELECT name FROM sources WHERE collected_day = ? AND fail_day = ? ORDER BY id')
    .bind(day, day).all<{ name: string }>();
  const parts: string[] = [];
  if (failed.results.length) {
    parts.push(`${failed.results.length} source${failed.results.length === 1 ? '' : 's'} failed: ${failed.results.map((f) => f.name).join(', ')}`);
  }
  if (waiting) parts.push(`${waiting} stor${waiting === 1 ? 'y' : 'ies'} still waiting for a summary`);

  const oldDay = localDay(env, Date.now() - KEEP_DAYS * 864e5);
  const insertSection = env.DB.prepare(
    'INSERT INTO brief_sections (day, topic_id, position, body, item_count) VALUES (?, ?, ?, ?, ?)');
  await env.DB.batch([
    env.DB.prepare('DELETE FROM brief_sections WHERE day = ?').bind(day),
    ...built.map((b, i) => insertSection.bind(day, b.topic.id, i, b.body, b.count)),
    env.DB.prepare(
      `INSERT INTO digests (day, body, item_count, created_at, status) VALUES (?, '', ?, ?, ?)
       ON CONFLICT(day) DO UPDATE SET body = excluded.body, item_count = excluded.item_count,
       created_at = excluded.created_at, status = excluded.status`)
      .bind(day, count, new Date().toISOString(), parts.length ? parts.join('; ') : null),
    env.DB.prepare('DELETE FROM items WHERE fetched_at < ?')
      .bind(new Date(Date.now() - KEEP_DAYS * 864e5).toISOString()),
    env.DB.prepare('DELETE FROM digests WHERE day < ?').bind(oldDay),
    env.DB.prepare('DELETE FROM brief_sections WHERE day < ?').bind(oldDay),
  ]);
  return { day, count };
}
