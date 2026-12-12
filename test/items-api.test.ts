import { test, expect } from 'vitest';
import { exports } from 'cloudflare:workers';
import { ensureSeeded } from '../src/topics.ts';
import { makeEnv, present } from './helpers/env.ts';
import type { ApiError, ItemsReply } from '../shared/types.ts';

async function seed(n: number): Promise<number> {
  const env = makeEnv({});
  await ensureSeeded(env);
  const row = await env.DB.prepare("SELECT id FROM topics WHERE slug = 'security'").first<{ id: number }>();
  const topic = present(row, 'the Security topic').id;
  const stmt = env.DB.prepare(
    `INSERT INTO items (id, url, title, source, published, fetched_at, summary, severity, topic_id, watch_hit)
     VALUES (?, ?, ?, 'S', ?, ?, 'x', ?, ?, ?)`);
  await env.DB.batch(Array.from({ length: n }, (_, i) => {
    const at = new Date(Date.now() - i * 60_000).toISOString();
    return stmt.bind(i + 1, `https://ex.com/${i}`, `Story ${i}`, at, at, i % 2 ? 'low' : 'critical', topic, i % 3 ? null : 'Apache');
  }));
  return topic;
}
const get = async (q: string): Promise<ItemsReply> =>
  (await (await exports.default.fetch(new Request(`http://x/api/items?${q}`))).json()) as ItemsReply;

test('pages walk every Article once, newest first, and end with next = null', async () => {
  await seed(7);
  const seen: number[] = [];
  let cursor = '';
  for (let guard = 0; guard < 10; guard++) {
    const page = await get(`limit=3${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
    seen.push(...page.items.map((i) => i.id));
    if (!page.next) break;
    expect(page.items).toHaveLength(3);
    cursor = page.next;
  }
  expect(seen).toStrictEqual([1, 2, 3, 4, 5, 6, 7]);
});

test('a page never holds more than the maximum, whatever limit is asked', async () => {
  await seed(60);
  const page = await get('limit=500');
  expect(page.items).toHaveLength(50);
  expect(page.next).not.toBeNull();
  expect((await get('')).items).toHaveLength(30);
});

test('filters apply on the server, so pages stay full', async () => {
  const topic = await seed(9);
  expect((await get('urgent=1')).items.every((i) => i.severity === 'critical')).toBe(true);
  expect((await get('watch=1')).items.map((i) => i.id)).toStrictEqual([1, 4, 7]);
  expect((await get(`topic=${topic + 99}`)).items).toHaveLength(0);
});

test('fresh counts Articles newer than since, and a bad cursor is refused', async () => {
  await seed(5);
  const since = new Date(Date.now() - 90_000).toISOString();
  expect((await get(`since=${encodeURIComponent(since)}`)).fresh).toBe(2);
  expect((await get('')).fresh).toBeUndefined();
  const res = await exports.default.fetch(new Request('http://x/api/items?cursor=nonsense'));
  expect(res.status).toBe(400);
  expect(((await res.json()) as ApiError).error).toBe('bad cursor');
});
