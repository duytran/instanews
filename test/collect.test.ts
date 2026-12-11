import { test, expect, afterEach } from 'vitest';
import { collectNext } from '../src/collect.ts';
import { ensureSeeded, loadTopics, markCollected, saveTopics } from '../src/topics.ts';
import { makeEnv, present } from './helpers/env.ts';
import { rss, serveFeeds, restoreFetch } from './helpers/feeds.ts';

afterEach(restoreFetch);
const DAY = '2026-12-11';

async function twoSourceTopic(env: Env): Promise<void> {
  await saveTopics(env, [{
    id: null, name: 'T', focus: '', watch: [{ name: 'Render', aliases: ['render.com'] }],
    sources: [{ name: 'A', url: 'https://a.test/feed' }, { name: 'B', url: 'https://b.test/feed' }],
  }]);
}

test('each tick collects the next Source and stores its Articles under the Topic', async () => {
  const env = makeEnv();
  await twoSourceTopic(env);
  serveFeeds({
    'https://a.test/feed': rss([['Outage hits deploys', 'Status at render.com is red', 'https://a.test/1']]),
    'https://b.test/feed': rss([['Other news', 'nothing', 'https://b.test/2']]),
  });
  expect(await collectNext(env, DAY)).toStrictEqual({ source: 'A', topic: 'T', added: 1, error: null });
  expect(await collectNext(env, DAY)).toMatchObject({ source: 'B', added: 1 });
  expect(await collectNext(env, DAY)).toBeNull();
  const { results } = await env.DB.prepare('SELECT url, watch_hit FROM items ORDER BY url').all();
  expect(results).toStrictEqual([
    { url: 'https://a.test/1', watch_hit: 'Render' },
    { url: 'https://b.test/2', watch_hit: null },
  ]);
});

test('the same story from two Sources is stored once and lists both Sources', async () => {
  const env = makeEnv();
  await twoSourceTopic(env);
  serveFeeds({
    'https://a.test/feed': rss([['F5 warns of zero-days', 'x', 'https://a.test/1']]),
    'https://b.test/feed': rss([['F5 warns of zero-days - B Daily', 'y', 'https://b.test/9?utm_source=x']]),
  });
  await collectNext(env, DAY);
  const second = present(await collectNext(env, DAY));
  expect(second.added).toBe(0);
  const { results } = await env.DB.prepare('SELECT url, source, also_in FROM items').all();
  expect(results).toStrictEqual([{ url: 'https://a.test/1', source: 'A', also_in: 'B' }]);
});

test('a Source that fails is reported, marked, and does not stop the next one', async () => {
  const env = makeEnv();
  await twoSourceTopic(env);
  serveFeeds({ 'https://b.test/feed': rss([['News', 'x', 'https://b.test/2']]) });
  const first = present(await collectNext(env, DAY));
  expect(first.source).toBe('A');
  expect(first.error).toMatch(/404/);
  expect(await collectNext(env, DAY)).toMatchObject({ source: 'B', added: 1, error: null });
  const row = await env.DB.prepare("SELECT fail_streak FROM sources WHERE name = 'A'").first<{ fail_streak: number }>();
  expect(row?.fail_streak).toBe(1);
});

test('saveTopics drops Topics that are not listed, with their Sources', async () => {
  const env = makeEnv();
  await twoSourceTopic(env);
  const { results } = await env.DB.prepare('SELECT slug FROM topics ORDER BY position').all<{ slug: string }>();
  expect(results.map((r) => r.slug)).toStrictEqual(['t']);     // the starter Topics were dropped
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM sources').first<{ n: number }>();
  expect(n?.n).toBe(2);
});

test('saveTopics keeps the built-in CISA Source and a Source failure history', async () => {
  const env = makeEnv();
  await ensureSeeded(env);
  const security = present((await loadTopics(env))[0]);
  const first = present(security.sources[0]);
  await markCollected(env, first.id, DAY, false);
  await saveTopics(env, [{
    id: security.id, name: 'Security', focus: 'f', watch: [],
    sources: security.sources.filter((s) => s.kind === 'rss').map((s) => ({ name: s.name, url: s.url })),
  }]);
  const after = present((await loadTopics(env))[0]);
  expect(after.sources.some((s) => s.kind === 'cisa')).toBe(true);
  expect(after.sources[0]).toMatchObject({ id: first.id, fail_streak: 1 });
  expect(after.focus).toBe('f');
});
