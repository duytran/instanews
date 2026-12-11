import { summarizeBatch } from './ai.ts';

const AI_BATCH = 6;

interface PendingRow {
  id: number; title: string; raw: string | null;
  topic_id: number; topic_name: string; focus: string; scale: string;
}

/**
 * Summarizes up to SUMMARIES_PER_RUN pending Articles, one AI call per batch of one Topic's Articles.
 * `waiting` is how many are still pending afterwards (shown in the Brief's status line).
 */
export async function summarizePending(env: Env): Promise<{ done: number; waiting: number }> {
  const limit = Math.min(Number(env.SUMMARIES_PER_RUN || 18), 30);
  const { results } = await env.DB.prepare(
    `SELECT i.id, i.title, i.raw, t.id AS topic_id, t.name AS topic_name, t.focus, t.scale
     FROM items i JOIN topics t ON t.id = i.topic_id
     WHERE i.summary IS NULL ORDER BY (i.watch_hit IS NOT NULL) DESC, i.published DESC LIMIT ?`)
    .bind(limit).all<PendingRow>();
  const byTopic = new Map<number, PendingRow[]>();
  for (const r of results) byTopic.set(r.topic_id, [...(byTopic.get(r.topic_id) ?? []), r]);
  const update = env.DB.prepare('UPDATE items SET summary = ?, severity = ?, tags = ? WHERE id = ?');
  for (const rows of byTopic.values()) {
    const first = rows[0];
    if (!first) continue;
    const topic = { name: first.topic_name, focus: first.focus, scale: first.scale === 'severity' ? 'severity' as const : 'importance' as const };
    for (let i = 0; i < rows.length; i += AI_BATCH) {
      const batch = rows.slice(i, i + AI_BATCH);
      const out = await summarizeBatch(env, batch, topic);
      await env.DB.batch(batch.map((it, j) => {
        const s = out[j];
        if (!s) throw new Error('missing summary for article ' + it.id);
        return update.bind(s.summary, s.severity, s.tags, it.id);
      }));
    }
  }
  const left = await env.DB.prepare('SELECT COUNT(*) AS n FROM items WHERE summary IS NULL AND topic_id IS NOT NULL')
    .first<{ n: number }>();
  return { done: results.length, waiting: left?.n ?? 0 };
}
