import { collectNext } from './collect.ts';
import { citedIds } from '../shared/brief.ts';
import { feedTitle, fetchHead } from './feeds.ts';
import { summarizePending } from './summarize.ts';
import { buildDigest } from './brief-build.ts';
import { ensureSeeded, loadTopics, remainingSources, resetCollected, saveTopics } from './topics.ts';
import { validateTopics } from './topic-config.ts';
import { localDay } from './day.ts';
import { errorMessage, isRecord } from '../shared/util.ts';
import type {
  FeedTitleReply,
  ApiError, Article, Brief, BriefSectionData, DigestReply, ItemsReply, Phase, PhaseReport,
  TopicsReply, TopicsSaveReply,
} from '../shared/types.ts';

// Free plan: 10 ms CPU per run. Network waiting does not count, so one tick = one Source.

// The columns of an Article, typed against the shared shape so renaming a field there breaks this list.
const ARTICLE_COLUMNS: Record<keyof Article, true> = {
  id: true, url: true, title: true, source: true, published: true, summary: true,
  severity: true, tags: true, watch_hit: true, topic_id: true, also_in: true,
};
const ITEMS_PAGE = 30;
const ITEMS_PAGE_MAX = 50;
const ARTICLE_SELECT = Object.keys(ARTICLE_COLUMNS).join(', ');

type Reply = DigestReply | ItemsReply | PhaseReport | TopicsReply | TopicsSaveReply | FeedTitleReply | ApiError;

const json = (data: Reply, status = 200): Response =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

/** Runs one pipeline step: collect the next due Source (and summarize), or write the Brief. */
export async function runStep(env: Env, phase: Phase, reset = false): Promise<PhaseReport> {
  if (phase === 'digest') {
    const d = await buildDigest(env);
    return { phase, day: d.day, count: d.count, remaining: 0 };
  }
  await ensureSeeded(env);
  if (reset) await resetCollected(env);
  const day = localDay(env);
  const got = await collectNext(env, day);
  const { done } = await summarizePending(env);
  return {
    phase, source: got?.source, topic: got?.topic, added: got?.added ?? 0,
    error: got?.error ?? null, summarized: done, remaining: await remainingSources(env, day),
  };
}

// ---- HTTP API ---------------------------------------------------------------

function authorized(req: Request, env: Env): boolean {
  const h = req.headers.get('authorization') || '';
  return !!env.ADMIN_TOKEN && h === `Bearer ${env.ADMIN_TOKEN}`;
}

interface SectionRow {
  body: string; item_count: number; id: number; slug: string; name: string; focus: string; scale: string;
}

async function sectionsFor(env: Env, brief: Brief): Promise<BriefSectionData[]> {
  const { results } = await env.DB.prepare(
    `SELECT s.body, s.item_count, t.id, t.slug, t.name, t.focus, t.scale
     FROM brief_sections s JOIN topics t ON t.id = s.topic_id WHERE s.day = ? ORDER BY s.position`)
    .bind(brief.day).all<SectionRow>();
  if (results.length) {
    return results.map((r) => ({
      body: r.body, item_count: r.item_count,
      topic: { id: r.id, slug: r.slug, name: r.name, focus: r.focus, scale: r.scale === 'severity' ? 'severity' : 'importance' },
    }));
  }
  // A Brief from before Topics: one body, shown as Security.
  const security = (await loadTopics(env)).find((t) => t.slug === 'security');
  return security && brief.body ? [{ body: brief.body, item_count: brief.item_count, topic: security }] : [];
}

async function api(req: Request, env: Env, url: URL): Promise<Response> {
  const p = url.pathname;

  if (p === '/api/digest') {
    const day = url.searchParams.get('day');
    const row = day
      ? await env.DB.prepare('SELECT * FROM digests WHERE day = ?').bind(day).first<Brief>()
      : await env.DB.prepare('SELECT * FROM digests ORDER BY day DESC LIMIT 1').first<Brief>();
    const { results: days } = await env.DB.prepare(
      'SELECT day, item_count FROM digests ORDER BY day DESC LIMIT 30').all<DigestReply['days'][number]>();
    const topics = await loadTopics(env);
    const sections = row ? await sectionsFor(env, row) : [];
    const ids = [...new Set(sections.flatMap((x) => citedIds(x.body)))].slice(0, 100);
    const { results: cited } = ids.length
      ? await env.DB.prepare(`SELECT ${ARTICLE_SELECT} FROM items WHERE id IN (${ids.map(() => '?').join(',')})`)
        .bind(...ids).all<Article>()
      : { results: [] as Article[] };
    return json({
      digest: row,
      sections,
      cited,
      days,
      watch: [...new Set(topics.flatMap((t) => t.watch.map((w) => w.name)))],
    });
  }

  if (p === '/api/items') {
    const day = url.searchParams.get('day');
    let from: string;
    let to: string;
    if (day && /^\d{4}-\d{2}-\d{2}$/.test(day)) {
      // Items in the 30h window before that day's brief, same as the digest.
      const off = Number(env.TZ_OFFSET_HOURS || 0) * 3600e3;
      to = new Date(Date.parse(day + 'T23:59:59Z') - off).toISOString();
      from = new Date(Date.parse(day + 'T00:00:00Z') - off - 30 * 3600e3).toISOString();
    } else {
      to = new Date(Date.now() + 3600e3).toISOString();
      from = new Date(Date.now() - 48 * 3600e3).toISOString();
    }
    const sort = 'COALESCE(published, fetched_at)';
    const limit = Math.min(Math.max(Math.trunc(Number(url.searchParams.get('limit'))) || ITEMS_PAGE, 1), ITEMS_PAGE_MAX);
    const where = [`${sort} BETWEEN ? AND ?`];
    const args: (string | number)[] = [from, to];
    const topic = Number(url.searchParams.get('topic'));
    if (Number.isInteger(topic) && topic > 0) { where.push('topic_id = ?'); args.push(topic); }
    if (url.searchParams.get('watch') === '1') where.push('watch_hit IS NOT NULL');
    if (url.searchParams.get('urgent') === '1') where.push("severity IN ('critical', 'must-read', 'high')");
    const since = url.searchParams.get('since');
    const fresh = since && !Number.isNaN(Date.parse(since))
      ? (await env.DB.prepare(`SELECT COUNT(*) AS n FROM items WHERE ${where.join(' AND ')} AND ${sort} > ?`)
        .bind(...args, new Date(since).toISOString()).first<{ n: number }>())?.n ?? 0
      : undefined;
    // Keyset paging: the cursor is the last row's sort time and id, so each page costs the same however deep it is.
    const cursor = url.searchParams.get('cursor');
    const at = cursor ? cursor.lastIndexOf('|') : -1;
    const lastId = at > 0 && cursor ? Number(cursor.slice(at + 1)) : NaN;
    if (cursor) {
      if (!Number.isInteger(lastId)) return json({ error: 'bad cursor' }, 400);
      const lastSort = cursor.slice(0, at);
      where.push(`(${sort} < ? OR (${sort} = ? AND id < ?))`);
      args.push(lastSort, lastSort, lastId);
    }
    const { results } = await env.DB.prepare(
      `SELECT ${ARTICLE_SELECT}, ${sort} AS sort_key FROM items WHERE ${where.join(' AND ')}
       ORDER BY ${sort} DESC, id DESC LIMIT ?`).bind(...args, limit + 1).all<Article & { sort_key: string }>();
    const page = results.slice(0, limit);
    const last = page[page.length - 1];
    const next = results.length > limit && last ? `${last.sort_key}|${last.id}` : null;
    return json({ items: page.map(({ sort_key: _k, ...it }) => it), next, ...(fresh === undefined ? {} : { fresh }) });
  }

  if (p === '/api/topics') {
    const max = Number(env.MAX_TOPICS || 5);
    if (req.method === 'GET') return json({ topics: await loadTopics(env), max_topics: max });
    if (req.method === 'PUT') {
      if (!authorized(req, env)) return json({ error: 'unauthorized' }, 401);
      let body: unknown;
      try { body = await req.json(); } catch { return json({ error: 'invalid JSON' }, 400); }
      const checked = validateTopics(isRecord(body) ? body.topics : undefined, max);
      if (!checked.ok) return json({ error: checked.error }, 400);
      const rematched = await saveTopics(env, checked.topics);
      return json({ topics: await loadTopics(env), max_topics: max, rematched });
    }
    return json({ error: 'method not allowed' }, 405);
  }

  if (p === '/api/feed-title' && req.method === 'GET') {
    if (!authorized(req, env)) return json({ error: 'unauthorized' }, 401);
    const address = url.searchParams.get('url') || '';
    try {
      const u = new URL(address);
      if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('protocol');
    } catch { return json({ error: 'not a web address' }, 400); }
    try { return json({ title: feedTitle(await fetchHead(address, 20_000)) }); } catch { return json({ title: null }); }
  }

  if (p === '/api/run' && req.method === 'POST') {
    if (!authorized(req, env)) return json({ error: 'unauthorized' }, 401);
    const phase = url.searchParams.get('phase');
    if (phase !== 'collect' && phase !== 'digest') return json({ error: 'bad phase' }, 400);
    return json(await runStep(env, phase, phase === 'collect' && url.searchParams.get('reset') === '1'));
  }

  return json({ error: 'not found' }, 404);
}

export default {
  async fetch(req, env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) {
      try { return await api(req, env, url); } catch (e) {
        console.log(e instanceof Error ? e.stack : e);
        return json({ error: errorMessage(e) }, 500);
      }
    }
    return env.ASSETS ? env.ASSETS.fetch(req) : json({ error: 'not found' }, 404);
  },

  // Cron (UTC):  "*/2 22 * * *" -> collect the next due Source (30 ticks; spare ticks catch up summaries)
  //              "0 23 * * *"   -> write the morning Brief
  async scheduled(event, env): Promise<void> {
    await runStep(env, event.cron === '0 23 * * *' ? 'digest' : 'collect');
  },
} satisfies ExportedHandler<Env>;
