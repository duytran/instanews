import { CISA_KEV_URL } from './feeds.ts';
import { entriesFromKeywords } from './watch.ts';
import { rematchRecent, watchStatements } from './watch-store.ts';
import type { TopicInput } from './topic-config.ts';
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
 * existed before Topics (no topic_id) go to Security; with no older Watch list, Security's falls back to
 * WATCH_KEYWORDS. Everything is one D1 batch, which is atomic: if a statement fails (for example the
 * database was not migrated), nothing is seeded, and the next request tries again from the start.
 */
export async function ensureSeeded(env: Env): Promise<void> {
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM topics').first<{ n: number }>();
  if (row && row.n > 0) return;
  const older = await env.DB.prepare('SELECT COUNT(*) AS n FROM watch_entries').first<{ n: number }>();
  const insTopic = env.DB.prepare('INSERT OR IGNORE INTO topics (slug, name, focus, scale, position) VALUES (?, ?, ?, ?, ?)');
  const insSource = env.DB.prepare(
    'INSERT INTO sources (topic_id, name, url, kind, position) SELECT id, ?, ?, ?, ? FROM topics WHERE slug = ?');
  const insWatch = env.DB.prepare(
    'INSERT INTO watch_entries (name, aliases, position, topic_id) SELECT ?, ?, ?, id FROM topics WHERE slug = ?');
  const statements: D1PreparedStatement[] = STARTER_TOPICS.map((t, i) => insTopic.bind(t.slug, t.name, t.focus, t.scale, i));
  for (const t of STARTER_TOPICS) {
    const sources = [
      ...t.feeds.map((f) => ({ ...f, kind: 'rss' })),
      ...(t.cisa ? [{ name: 'CISA KEV', url: CISA_KEV_URL, kind: 'cisa' }] : []),
    ];
    statements.push(...sources.map((src, i) => insSource.bind(src.name, src.url, src.kind, i, t.slug)));
    if (t.slug === 'security') {
      statements.push(
        env.DB.prepare("UPDATE items SET topic_id = (SELECT id FROM topics WHERE slug = 'security') WHERE topic_id IS NULL"),
        env.DB.prepare("UPDATE watch_entries SET topic_id = (SELECT id FROM topics WHERE slug = 'security') WHERE topic_id IS NULL"),
      );
    }
    const watch: readonly WatchInput[] = t.slug === 'security'
      ? (older?.n ? [] : entriesFromKeywords(env.WATCH_KEYWORDS))
      : t.watch;
    statements.push(...watch.map((w, i) => insWatch.bind(w.name, w.aliases.join(','), i, t.slug)));
  }
  await env.DB.batch(statements);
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

const slugify = (name: string): string =>
  name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'topic';

function uniqueSlug(name: string, taken: ReadonlySet<string>): string {
  const base = slugify(name);
  let slug = base;
  for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;
  return slug;
}

/**
 * Saves the owner's Topics as given: Topics not listed are deleted with their Sources, Watch entries and
 * Articles; listed ones are updated (a Source is matched by URL so its failure history survives); `id: null`
 * creates one. The built-in CISA Source is never removed. Returns how many recent Articles changed their
 * Watch match. Several D1 batches, not one transaction: acceptable for one owner.
 */
export async function saveTopics(env: Env, topics: readonly TopicInput[]): Promise<number> {
  await ensureSeeded(env);
  const { results: existing } = await env.DB.prepare('SELECT id, slug FROM topics').all<{ id: number; slug: string }>();
  const keep = new Set(topics.flatMap((t) => (t.id === null ? [] : [t.id])));
  const drop = existing.filter((r) => !keep.has(r.id));
  if (drop.length) {
    await env.DB.batch(drop.flatMap((r) => [
      ...['sources', 'watch_entries', 'items', 'brief_sections']
        .map((table) => env.DB.prepare(`DELETE FROM ${table} WHERE topic_id = ?`).bind(r.id)),
      env.DB.prepare('DELETE FROM topics WHERE id = ?').bind(r.id),
    ]));
  }
  const slugs = new Set(existing.map((r) => r.slug));
  let rematched = 0;
  for (const [position, t] of topics.entries()) {
    const batch: D1PreparedStatement[] = [];
    let id = t.id !== null && existing.some((r) => r.id === t.id) ? t.id : null;
    if (id === null) {
      const slug = uniqueSlug(t.name, slugs);
      slugs.add(slug);
      const r = await env.DB.prepare('INSERT INTO topics (slug, name, focus, scale, position) VALUES (?, ?, ?, ?, ?)')
        .bind(slug, t.name, t.focus, 'importance', position).run();
      id = r.meta.last_row_id;
    } else {
      batch.push(env.DB.prepare('UPDATE topics SET name = ?, focus = ?, position = ? WHERE id = ?')
        .bind(t.name, t.focus, position, id));
    }
    const { results: have } = await env.DB.prepare('SELECT id, url, kind FROM sources WHERE topic_id = ?')
      .bind(id).all<{ id: number; url: string; kind: string }>();
    const wanted = new Set(t.sources.map((s) => s.url));
    const haveUrls = new Set(have.map((s) => s.url));
    for (const s of have) {
      if (s.kind === 'rss' && !wanted.has(s.url)) batch.push(env.DB.prepare('DELETE FROM sources WHERE id = ?').bind(s.id));
    }
    for (const [i, s] of t.sources.entries()) {
      batch.push(haveUrls.has(s.url)
        ? env.DB.prepare('UPDATE sources SET name = ?, position = ? WHERE topic_id = ? AND url = ?').bind(s.name, i, id, s.url)
        : env.DB.prepare('INSERT INTO sources (topic_id, name, url, kind, position) VALUES (?, ?, ?, ?, ?)')
          .bind(id, s.name, s.url, 'rss', i));
    }
    batch.push(...watchStatements(env, id, t.watch));
    await env.DB.batch(batch);
    rematched += await rematchRecent(env, t.watch, id);
  }
  return rematched;
}
