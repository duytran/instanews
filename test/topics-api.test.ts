import { test, expect } from 'vitest';
import { exports } from 'cloudflare:workers';
import type { ApiError, TopicConfig, TopicsReply, TopicsSaveReply } from '../shared/types.ts';
import { present } from './helpers/env.ts';

const AUTH = { authorization: 'Bearer secret', 'content-type': 'application/json' };
const get = async (): Promise<TopicsReply> =>
  (await (await exports.default.fetch(new Request('http://x/api/topics'))).json()) as TopicsReply;
const put = (body: unknown, headers: Record<string, string> = AUTH): Promise<Response> =>
  exports.default.fetch(new Request('http://x/api/topics', { method: 'PUT', headers, body: JSON.stringify(body) }));
const draft = (t: TopicConfig): Record<string, unknown> => ({
  id: t.id, name: t.name, focus: t.focus,
  sources: t.sources.filter((s) => s.kind === 'rss').map((s) => ({ name: s.name, url: s.url })),
  watch: t.watch.map((w) => ({ name: w.name, aliases: w.aliases })),
});

test('GET lists the starter Topics with their Sources and the Topic limit', async () => {
  const j = await get();
  expect(j.topics.map((t) => t.name)).toStrictEqual(['Security', 'AI']);
  expect(j.max_topics).toBe(5);
  expect(present(j.topics[0]).sources.some((s) => s.kind === 'cisa')).toBe(true);
});

test('PUT needs the admin token', async () => {
  expect((await put({ topics: [] }, { 'content-type': 'application/json' })).status).toBe(401);
  expect((await put({ topics: [] }, { ...AUTH, authorization: 'Bearer wrong' })).status).toBe(401);
});

test('PUT creates a Topic and keeps the built-in CISA Source', async () => {
  const { topics } = await get();
  const res = await put({ topics: [draft(present(topics[0])), { id: null, name: 'Cooking', focus: 'Recipes',
    sources: [{ name: 'Blog', url: 'https://cook.test/feed' }], watch: [{ name: 'Pasta', aliases: 'pasta' }] }] });
  expect(res.status).toBe(200);
  const saved = (await res.json()) as TopicsSaveReply;
  expect(saved.topics.map((t) => t.name)).toStrictEqual(['Security', 'Cooking']);
  expect(present(saved.topics[0]).sources.some((s) => s.kind === 'cisa')).toBe(true);
  expect(present(saved.topics[1])).toMatchObject({ scale: 'importance', slug: 'cooking' });
  expect(present(saved.topics[1]).watch.map((w) => w.name)).toStrictEqual(['Pasta']);
});

test('PUT with a bad Source returns 400 and changes nothing', async () => {
  const res = await put({ topics: [{ id: null, name: 'X', focus: '', sources: [{ name: 'a', url: 'nope' }], watch: [] }] });
  expect(res.status).toBe(400);
  expect(((await res.json()) as ApiError).error).toMatch(/web address/);
  expect((await get()).topics.map((t) => t.name)).toStrictEqual(['Security', 'AI']);
});

test('PUT rejects invalid JSON and other methods are not allowed', async () => {
  const bad = await exports.default.fetch(new Request('http://x/api/topics', { method: 'PUT', headers: AUTH, body: 'not json' }));
  expect(bad.status).toBe(400);
  const del = await exports.default.fetch(new Request('http://x/api/topics', { method: 'DELETE' }));
  expect(del.status).toBe(405);
});

test('feed-title needs the admin token and a web address', async () => {
  const call = (q: string, headers: Record<string, string>): Promise<Response> =>
    exports.default.fetch(new Request(`http://x/api/feed-title?url=${encodeURIComponent(q)}`, { headers }));
  expect((await call('https://a.test/feed', {})).status).toBe(401);
  expect((await call('not a url', { authorization: 'Bearer secret' })).status).toBe(400);
  expect((await call('ftp://a.test/feed', { authorization: 'Bearer secret' })).status).toBe(400);
});
