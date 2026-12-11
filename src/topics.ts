import { CISA_KEV_URL } from './feeds.ts';
import { entriesFromKeywords } from './watch.ts';
import { loadWatch, watchStatements } from './watch-store.ts';
import type { Scale, SourceInfo, TopicConfig, TopicSummary, WatchInput } from '../shared/types.ts';

interface Starter {
  slug: string;
  name: string;
  focus: string;
  scale: Scale;
  feeds: { name: string; url: string }[];
  cisa: boolean;
  watch: WatchInput[];
}

// The Topics a new install starts with. Feeds were checked to serve RSS on 2026-12-11.
// Anthropic's news page has no RSS feed, so it is not here; add one in the app if it gets one.
export const STARTER_TOPICS: Starter[] = [
  {
    slug: 'security', name: 'Security', scale: 'severity', cisa: true, watch: [],
    focus: 'Vulnerabilities, attacks and breaches that affect a small website owner.',
    feeds: [
      { name: 'The Hacker News', url: 'https://feeds.feedburner.com/TheHackersNews' },
      { name: 'BleepingComputer', url: 'https://www.bleepingcomputer.com/feed/' },
      { name: 'Krebs on Security', url: 'https://krebsonsecurity.com/feed/' },
      { name: 'SecurityWeek', url: 'https://www.securityweek.com/feed/' },
      { name: 'Dark Reading', url: 'https://www.darkreading.com/rss.xml' },
      { name: 'The Record', url: 'https://therecord.media/feed' },
      { name: 'Cloudflare Blog', url: 'https://blog.cloudflare.com/rss/' },
    ],
  },
  {
    slug: 'ai', name: 'AI', scale: 'importance', cisa: false,
    watch: [
      { name: 'Claude', aliases: ['claude', 'anthropic'] },
      { name: 'Workers AI', aliases: ['workers ai'] },
    ],
    focus: 'Practical AI news that changes my work: model, tool and API releases, pricing, and Cloudflare Workers AI. Skip funding news and hype.',
    feeds: [
      { name: 'OpenAI', url: 'https://openai.com/news/rss.xml' },
      { name: 'Cloudflare Blog (AI)', url: 'https://blog.cloudflare.com/tag/ai/rss/' },
      { name: 'Simon Willison', url: 'https://simonwillison.net/atom/everything/' },
      { name: 'Hugging Face', url: 'https://huggingface.co/blog/feed.xml' },
      { name: 'GitHub Blog (AI)', url: 'https://github.blog/ai-and-ml/feed/' },
      { name: 'TechCrunch AI', url: 'https://techcrunch.com/category/artificial-intelligence/feed/' },
    ],
  },
];

interface TopicRow { id: number; slug: string; name: string; focus: string; scale: string }

const toSummary = (r: TopicRow): TopicSummary => ({
  id: r.id, slug: r.slug, name: r.name, focus: r.focus, scale: r.scale === 'severity' ? 'severity' : 'importance',
});

/**
 * Creates the starter Topics the first time the `topics` table is empty. Articles and Watch entries that
 * existed before Topics (no topic_id) go to Security; Security's Watch list then falls back to WATCH_KEYWORDS.
 */
export async function ensureSeeded(env: Env): Promise<void> {
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM topics').first<{ n: number }>();
  if (row && row.n > 0) return;
  const insTopic = env.DB.prepare('INSERT OR IGNORE INTO topics (slug, name, focus, scale, position) VALUES (?, ?, ?, ?, ?)');
  const insSource = env.DB.prepare('INSERT INTO sources (topic_id, name, url, kind, position) VALUES (?, ?, ?, ?, ?)');
  for (const [position, t] of STARTER_TOPICS.entries()) {
    await insTopic.bind(t.slug, t.name, t.focus, t.scale, position).run();
    const topic = await env.DB.prepare('SELECT id FROM topics WHERE slug = ?').bind(t.slug).first<{ id: number }>();
    if (!topic) throw new Error(`could not seed topic ${t.slug}`);
    const sources = [
      ...t.feeds.map((f) => ({ ...f, kind: 'rss' })),
      ...(t.cisa ? [{ name: 'CISA KEV', url: CISA_KEV_URL, kind: 'cisa' }] : []),
    ];
    await env.DB.batch(sources.map((s, i) => insSource.bind(topic.id, s.name, s.url, s.kind, i)));
    let watch: readonly WatchInput[] = t.watch;
    if (t.slug === 'security') {
      await env.DB.batch([
        env.DB.prepare('UPDATE items SET topic_id = ? WHERE topic_id IS NULL').bind(topic.id),
        env.DB.prepare('UPDATE watch_entries SET topic_id = ? WHERE topic_id IS NULL').bind(topic.id),
      ]);
      watch = (await loadWatch(env, topic.id)).length ? [] : entriesFromKeywords(env.WATCH_KEYWORDS);
    }
    if (watch.length) await env.DB.batch(watchStatements(env, topic.id, watch));
  }
}

/** Every Topic with its Sources and Watch list, in display order. */
export async function loadTopics(env: Env): Promise<TopicConfig[]> {
  await ensureSeeded(env);
  const [topics, sources, watch] = await Promise.all([
    env.DB.prepare('SELECT id, slug, name, focus, scale FROM topics ORDER BY position, id').all<TopicRow>(),
    env.DB.prepare('SELECT id, topic_id, name, url, kind, fail_streak FROM sources ORDER BY position, id')
      .all<SourceInfo & { topic_id: number }>(),
    env.DB.prepare('SELECT id, topic_id, name, aliases FROM watch_entries ORDER BY position, id')
      .all<{ id: number; topic_id: number; name: string; aliases: string }>(),
  ]);
  return topics.results.map((r) => ({
    ...toSummary(r),
    sources: sources.results.filter((s) => s.topic_id === r.id).map(({ topic_id: _t, ...s }) => s),
    watch: watch.results.filter((w) => w.topic_id === r.id)
      .map((w) => ({ id: w.id, name: w.name, aliases: w.aliases.split(',') })),
  }));
}

/** A Source that is due, with the Topic it feeds. */
export interface DueSource {
  id: number;
  name: string;
  url: string;
  kind: 'rss' | 'cisa';
  topic: TopicSummary;
}

interface DueRow {
  id: number; name: string; url: string; kind: string;
  topic_id: number; slug: string; topic_name: string; focus: string; scale: string;
}

/** The next Source not yet collected on `day`, in Topic then Source order. */
export async function nextSource(env: Env, day: string): Promise<DueSource | null> {
  const r = await env.DB.prepare(
    `SELECT s.id, s.name, s.url, s.kind, t.id AS topic_id, t.slug, t.name AS topic_name, t.focus, t.scale
     FROM sources s JOIN topics t ON t.id = s.topic_id
     WHERE s.collected_day IS NOT ? ORDER BY t.position, s.position, s.id LIMIT 1`).bind(day).first<DueRow>();
  if (!r) return null;
  return {
    id: r.id, name: r.name, url: r.url, kind: r.kind === 'cisa' ? 'cisa' : 'rss',
    topic: toSummary({ id: r.topic_id, slug: r.slug, name: r.topic_name, focus: r.focus, scale: r.scale }),
  };
}

export async function remainingSources(env: Env, day: string): Promise<number> {
  const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM sources WHERE collected_day IS NOT ?')
    .bind(day).first<{ n: number }>();
  return r?.n ?? 0;
}

/** Marks a Source as collected for `day`. A failure raises fail_streak once per day; a success resets it. */
export async function markCollected(env: Env, id: number, day: string, ok: boolean): Promise<void> {
  if (ok) {
    await env.DB.prepare('UPDATE sources SET collected_day = ?, fail_streak = 0, last_ok = ? WHERE id = ?')
      .bind(day, new Date().toISOString(), id).run();
    return;
  }
  await env.DB.prepare(
    `UPDATE sources SET collected_day = ?,
       fail_streak = CASE WHEN fail_day = ? THEN fail_streak ELSE fail_streak + 1 END, fail_day = ?
     WHERE id = ?`).bind(day, day, day, id).run();
}

/** Makes every Source due again (used by Refresh). */
export async function resetCollected(env: Env): Promise<void> {
  await env.DB.prepare('UPDATE sources SET collected_day = NULL').run();
}
