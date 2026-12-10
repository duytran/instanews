import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.ts';
import { makeEnv } from './helpers/env.ts';

interface EntryReply { entries: { id: number | null; name: string; aliases: string[] }[]; rematched?: number }
interface ErrorReply { error: string }

const put = (env: Env, body: unknown, token: string | null = 'secret'): Promise<Response> =>
  worker.fetch(new Request('http://x/api/watch', {
    method: 'PUT',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  }), env);
const get = (env: Env): Promise<Response> => worker.fetch(new Request('http://x/api/watch'), env);
const names = async (env: Env): Promise<string[]> =>
  ((await (await get(env)).json()) as EntryReply).entries.map((e) => e.name);

test('GET returns the seeded list before anything is saved', async () => {
  const env = makeEnv({ WATCH_KEYWORDS: 'php' });
  const res = await get(env);
  assert.equal(res.status, 200);
  assert.deepEqual(((await res.json()) as EntryReply).entries, [{ id: null, name: 'php', aliases: ['php'] }]);
});

test('PUT without a valid token is rejected and changes nothing', async () => {
  const env = makeEnv({ WATCH_KEYWORDS: 'php' });
  assert.equal((await put(env, { entries: [{ name: 'Render' }] }, null)).status, 401);
  assert.equal((await put(env, { entries: [{ name: 'Render' }] }, 'wrong')).status, 401);
  assert.deepEqual(await names(env), ['php']);
});

test('PUT saves the list, and GET returns it', async () => {
  const env = makeEnv();
  const res = await put(env, { entries: [
    { name: 'Render', aliases: 'render.com, render hosting' },
    { name: 'Medusa' },
  ] });
  assert.equal(res.status, 200);
  const saved = (await res.json()) as EntryReply;
  assert.deepEqual(saved.entries.map((e) => [e.name, e.aliases]),
    [['Render', ['render.com', 'render hosting']], ['Medusa', ['Medusa']]]);
  assert.deepEqual(await names(env), ['Render', 'Medusa']);
});

test('PUT re-matches recent Articles and reports how many changed', async () => {
  const env = makeEnv();
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO items (id, url, title, source, fetched_at, raw) VALUES (1, 'https://ex.com/1', 'Medusa store bug', 'S', ?, 'x')`)
    .bind(now).run();
  const saved = (await (await put(env, { entries: [{ name: 'Medusa', aliases: ['medusa'] }] })).json()) as EntryReply;
  assert.equal(saved.rematched, 1);
  const row = await env.DB.prepare('SELECT watch_hit FROM items WHERE id = 1').first<{ watch_hit: string | null }>();
  assert.equal(row?.watch_hit, 'Medusa');
});

test('PUT rejects bad input with a message and keeps the old list', async () => {
  const env = makeEnv({ WATCH_KEYWORDS: 'php' });
  let res = await put(env, { entries: [] });
  assert.equal(res.status, 400);
  assert.equal(((await res.json()) as ErrorReply).error, 'add at least one entry');
  res = await put(env, { entries: [{ name: 'a,b' }] });
  assert.equal(((await res.json()) as ErrorReply).error, 'names cannot contain commas');
  res = await put(env, 'not json');
  assert.equal(res.status, 400);
  assert.equal(((await res.json()) as ErrorReply).error, 'invalid JSON');
  assert.deepEqual(await names(env), ['php']);
});

test('other methods are not allowed', async () => {
  const res = await worker.fetch(new Request('http://x/api/watch', { method: 'DELETE' }), makeEnv());
  assert.equal(res.status, 405);
});
