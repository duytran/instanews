import { CISA_KEV_URL, fetchText, fetchHead, parseFeed, parseKev } from './feeds.js';
import { summarizeBatch, writeDigest } from './ai.js';
import { SOURCES, DIGEST_STEP } from './sources.js';
import { compileWatch, validateEntries } from './watch.js';
import { loadWatch, saveWatch, rematchRecent } from './watch-store.js';
import { citationsToUrls } from '../shared/brief.ts';

// One "source" is collected per step so each Worker run stays tiny
// (the free plan allows 10 ms CPU per run; network waiting doesn't count).
const AI_BATCH = 6;
const KEEP_DAYS = 30;
const SEV_RANK = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

function localDay(env, ms = Date.now()) {
  const off = Number(env.TZ_OFFSET_HOURS || 0) * 3600e3;
  return new Date(ms + off).toISOString().slice(0, 10);
}

// ---- pipeline ---------------------------------------------------------------

async function collect(env, index) {
  const src = SOURCES[index];
  const since = new Date(Date.now() - 3 * 864e5).toISOString();
  let items;
  if (src.kev) {
    items = parseKev(await fetchHead(CISA_KEV_URL, 120_000), since);
  } else {
    items = parseFeed(await fetchText(src.url), src.name)
      .filter((it) => !it.published || it.published >= since)
      .slice(0, 30);
  }
  const match = compileWatch(await loadWatch(env));
  const now = new Date().toISOString();
  if (items.length) {
    const stmt = env.DB.prepare(
      `INSERT OR IGNORE INTO items (url, title, source, published, fetched_at, raw, watch_hit)
       VALUES (?, ?, ?, ?, ?, ?, ?)`);
    await env.DB.batch(items.map((it) =>
      stmt.bind(it.url, it.title, it.source, it.published, now, it.raw,
        match(`${it.title} ${it.raw}`))));
  }
  return items.length;
}

async function summarizePending(env) {
  const limit = Math.min(Number(env.SUMMARIES_PER_RUN || 18), 30);
  const { results } = await env.DB.prepare(
    `SELECT id, title, raw FROM items WHERE summary IS NULL
     ORDER BY (watch_hit IS NOT NULL) DESC, published DESC LIMIT ?`).bind(limit).all();
  const update = env.DB.prepare('UPDATE items SET summary = ?, severity = ?, tags = ? WHERE id = ?');
  for (let i = 0; i < results.length; i += AI_BATCH) {
    const batch = results.slice(i, i + AI_BATCH);
    const out = await summarizeBatch(env, batch);
    await env.DB.batch(batch.map((it, j) => update.bind(out[j].summary, out[j].severity, out[j].tags, it.id)));
  }
  return results.length;
}

async function buildDigest(env) {
  await summarizePending(env);
  const day = localDay(env);
  const since = new Date(Date.now() - 30 * 3600e3).toISOString();
  const { results } = await env.DB.prepare(
    `SELECT id, url, title, source, summary, severity, watch_hit FROM items
     WHERE summary IS NOT NULL AND COALESCE(published, fetched_at) >= ?`).bind(since).all();
  results.sort((a, b) =>
    (b.watch_hit ? 1 : 0) - (a.watch_hit ? 1 : 0) || SEV_RANK[a.severity] - SEV_RANK[b.severity]);
  const body = results.length
    ? await writeDigest(env, results, (await loadWatch(env)).map((e) => e.name).join(', '))
    : 'ACT NOW:\nNothing urgent.\nWORTH KNOWING:\n- No new stories in the last 24 hours.';
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO digests (day, body, item_count, created_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(day) DO UPDATE SET body = excluded.body, item_count = excluded.item_count,
       created_at = excluded.created_at`).bind(day, body, results.length, new Date().toISOString()),
    env.DB.prepare('DELETE FROM items WHERE fetched_at < ?')
      .bind(new Date(Date.now() - KEEP_DAYS * 864e5).toISOString()),
  ]);
  return { day, body, count: results.length, urls: new Map(results.map((r) => [r.id, r.url])) };
}

export function telegramText(digest, appUrl) {
  return (`🛡 Morning security brief – ${digest.day} (${digest.count} stories)\n\n` +
    citationsToUrls(digest.body, digest.urls) + (appUrl ? `\n\n${appUrl}` : '')).slice(0, 4000);
}

async function notifyTelegram(env, digest) {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return;
  const text = telegramText(digest, env.APP_URL);
  const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text, disable_web_page_preview: true }),
  });
  if (!res.ok) console.log('Telegram failed:', res.status, await res.text());
}

/** Runs one pipeline step. Steps 0..N-1 collect a source, step N writes the digest. */
export async function runStep(env, step) {
  if (step < DIGEST_STEP) {
    let added = 0, error = null;
    try { added = await collect(env, step); } catch (e) { error = e.message; console.log(error); }
    const summarized = await summarizePending(env);
    return { step, source: SOURCES[step].name, added, summarized, error, next: step + 1 };
  }
  if (step === DIGEST_STEP) {
    const digest = await buildDigest(env);
    return { step, digest: digest.day, count: digest.count, next: null, digestObj: digest };
  }
  return { step, summarized: await summarizePending(env), next: null };
}

// ---- HTTP API ---------------------------------------------------------------

function authorized(req, env) {
  const h = req.headers.get('authorization') || '';
  return env.ADMIN_TOKEN && h === `Bearer ${env.ADMIN_TOKEN}`;
}

async function api(req, env, url) {
  const p = url.pathname;

  if (p === '/api/digest') {
    const day = url.searchParams.get('day');
    const row = day
      ? await env.DB.prepare('SELECT * FROM digests WHERE day = ?').bind(day).first()
      : await env.DB.prepare('SELECT * FROM digests ORDER BY day DESC LIMIT 1').first();
    const { results: days } = await env.DB.prepare(
      'SELECT day, item_count FROM digests ORDER BY day DESC LIMIT 14').all();
    return json({ digest: row, days, watch: (await loadWatch(env)).map((e) => e.name) });
  }

  if (p === '/api/items') {
    const day = url.searchParams.get('day');
    let from, to;
    if (day && /^\d{4}-\d{2}-\d{2}$/.test(day)) {
      // Items in the 30h window before that day's brief, same as the digest.
      const off = Number(env.TZ_OFFSET_HOURS || 0) * 3600e3;
      to = new Date(Date.parse(day + 'T23:59:59Z') - off).toISOString();
      from = new Date(Date.parse(day + 'T00:00:00Z') - off - 30 * 3600e3).toISOString();
    } else {
      to = new Date(Date.now() + 3600e3).toISOString();
      from = new Date(Date.now() - 48 * 3600e3).toISOString();
    }
    const { results } = await env.DB.prepare(
      `SELECT id, url, title, source, published, summary, severity, tags, watch_hit FROM items
       WHERE COALESCE(published, fetched_at) BETWEEN ? AND ?
       ORDER BY COALESCE(published, fetched_at) DESC LIMIT 200`).bind(from, to).all();
    return json({ items: results });
  }

  if (p === '/api/watch') {
    if (req.method === 'GET') return json({ entries: await loadWatch(env) });
    if (req.method === 'PUT') {
      if (!authorized(req, env)) return json({ error: 'unauthorized' }, 401);
      let body;
      try { body = await req.json(); } catch { return json({ error: 'invalid JSON' }, 400); }
      const checked = validateEntries(body?.entries);
      if (!checked.ok) return json({ error: checked.error }, 400);
      await saveWatch(env, checked.entries);
      const rematched = await rematchRecent(env, checked.entries);
      return json({ entries: await loadWatch(env), rematched });
    }
    return json({ error: 'method not allowed' }, 405);
  }

  if (p === '/api/run' && req.method === 'POST') {
    if (!authorized(req, env)) return json({ error: 'unauthorized' }, 401);
    const step = Number(url.searchParams.get('step') || 0);
    if (!Number.isInteger(step) || step < 0 || step > DIGEST_STEP) return json({ error: 'bad step' }, 400);
    const r = await runStep(env, step);
    delete r.digestObj;
    return json({ ...r, total: DIGEST_STEP + 1 });
  }

  return json({ error: 'not found' }, 404);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) {
      try { return await api(req, env, url); } catch (e) {
        console.log(e.stack);
        return json({ error: e.message }, 500);
      }
    }
    return env.ASSETS.fetch(req);
  },

  // Cron (UTC):  "*/5 22 * * *" -> steps 0..11 (one source each, then catch-up summaries)
  //              "0 23 * * *"   -> write the morning brief + Telegram
  async scheduled(event, env, ctx) {
    const d = new Date(event.scheduledTime);
    if (event.cron === '0 23 * * *') {
      const r = await runStep(env, DIGEST_STEP);
      await notifyTelegram(env, r.digestObj);
    } else {
      const step = Math.floor(d.getUTCMinutes() / 5);
      await runStep(env, step < DIGEST_STEP ? step : DIGEST_STEP + 1);
    }
  },
};
