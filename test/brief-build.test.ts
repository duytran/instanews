import { test, expect, afterEach } from 'vitest';
import { buildDigest } from '../src/brief-build.ts';
import { collectNext } from '../src/collect.ts';
import { saveTopics } from '../src/topics.ts';
import { localDay } from '../src/day.ts';
import { aiReplying, makeEnv, present } from './helpers/env.ts';
import { serveFeeds, restoreFetch } from './helpers/feeds.ts';

afterEach(restoreFetch);

const BODY = 'ACT NOW:\nNothing urgent.\nWORTH KNOWING:\n- Something happened worth reading (#1)\n- And one more thing';

async function twoTopics(env: Env): Promise<{ x: number; y: number }> {
  await saveTopics(env, [
    { id: null, name: 'X', focus: 'x', sources: [{ name: 'SX', url: 'https://x.test/feed' }], watch: [] },
    { id: null, name: 'Y', focus: 'y', sources: [{ name: 'SY', url: 'https://y.test/feed' }], watch: [] },
  ]);
  const { results } = await env.DB.prepare('SELECT id FROM topics ORDER BY position').all<{ id: number }>();
  return { x: present(results[0]).id, y: present(results[1]).id };
}

function addItem(env: Env, topicId: number, title: string, label: string): D1PreparedStatement {
  const now = new Date().toISOString();
  return env.DB.prepare(
    `INSERT INTO items (url, title, source, published, fetched_at, summary, severity, topic_id)
     VALUES (?, ?, 'S', ?, ?, 'sum', ?, ?)`).bind(`https://e.test/${title}`, title, now, now, label, topicId);
}

test('the Brief has one section per Topic, the Topic with the most important story first', async () => {
  const env = makeEnv({ AI: aiReplying(BODY) });
  const { x, y } = await twoTopics(env);
  await env.DB.batch([addItem(env, x, 'a', 'skip'), addItem(env, y, 'b', 'must-read')]);

  const r = await buildDigest(env);

  expect(r.count).toBe(2);
  const { results } = await env.DB.prepare(
    'SELECT topic_id, position, item_count FROM brief_sections WHERE day = ? ORDER BY position').bind(r.day).all();
  expect(results).toStrictEqual([
    { topic_id: y, position: 0, item_count: 1 },
    { topic_id: x, position: 1, item_count: 1 },
  ]);
  const digest = await env.DB.prepare('SELECT status FROM digests WHERE day = ?').bind(r.day).first<{ status: string | null }>();
  expect(digest?.status).toBeNull();
});

test('a Topic with no stories still gets a calm section, and failed Sources show in the status line', async () => {
  const env = makeEnv({ AI: aiReplying(BODY) });
  await twoTopics(env);
  serveFeeds({});                        // every feed answers 404
  await collectNext(env, localDay(env)); // Source SX fails
  const r = await buildDigest(env);
  const sections = await env.DB.prepare('SELECT body FROM brief_sections WHERE day = ?').bind(r.day).all<{ body: string }>();
  expect(sections.results).toHaveLength(2);
  expect(sections.results.every((s) => /Nothing urgent/.test(s.body))).toBe(true);
  const d = await env.DB.prepare('SELECT status FROM digests WHERE day = ?').bind(r.day).first<{ status: string }>();
  expect(d?.status).toBe('1 source failed: SX');
});

test('stories waiting for a summary are named in the status line', async () => {
  const env = makeEnv({ AI: aiReplying(BODY), SUMMARIES_PER_RUN: '1' });
  const { x } = await twoTopics(env);
  const now = new Date().toISOString();
  await env.DB.batch(['a', 'b', 'c'].map((t) => env.DB.prepare(
    "INSERT INTO items (url, title, source, published, fetched_at, topic_id) VALUES (?, ?, 'S', ?, ?, ?)")
    .bind(`https://e.test/${t}`, t, now, now, x)));
  const r = await buildDigest(env);
  const d = await env.DB.prepare('SELECT status FROM digests WHERE day = ?').bind(r.day).first<{ status: string }>();
  expect(d?.status).toMatch(/2 stories still waiting for a summary/);
});

test('Briefs older than 30 days are deleted', async () => {
  const env = makeEnv({ AI: aiReplying(BODY) });
  await twoTopics(env);
  await env.DB.prepare("INSERT INTO digests (day, body, item_count, created_at) VALUES ('2020-01-01', 'old', 0, 'x')").run();
  await buildDigest(env);
  const old = await env.DB.prepare("SELECT COUNT(*) AS n FROM digests WHERE day = '2020-01-01'").first<{ n: number }>();
  expect(old?.n).toBe(0);
});
