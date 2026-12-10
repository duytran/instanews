import { test, expect } from 'vitest';
import { env, exports } from 'cloudflare:workers';

interface EntryReply { entries: { id: number | null; name: string; aliases: string[] }[]; rematched?: number }
interface ErrorReply { error: string }

const put = (body: unknown, token: string | null = 'secret'): Promise<Response> =>
  exports.default.fetch(new Request('http://x/api/watch', {
    method: 'PUT',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  }));
const get = (): Promise<Response> => exports.default.fetch(new Request('http://x/api/watch'));
const names = async (): Promise<string[]> =>
  ((await (await get()).json()) as EntryReply).entries.map((e) => e.name);

test('GET returns the seeded list before anything is saved', async () => {
  const res = await get();
  expect(res.status).toBe(200);
  expect(((await res.json()) as EntryReply).entries).toStrictEqual([{ id: null, name: 'php', aliases: ['php'] }]);
});

test('PUT without a valid token is rejected and changes nothing', async () => {
  expect((await put({ entries: [{ name: 'Render' }] }, null)).status).toBe(401);
  expect((await put({ entries: [{ name: 'Render' }] }, 'wrong')).status).toBe(401);
  expect(await names()).toStrictEqual(['php']);
});

test('PUT saves the list, and GET returns it', async () => {
  const res = await put({ entries: [
    { name: 'Render', aliases: 'render.com, render hosting' },
    { name: 'Medusa' },
  ] });
  expect(res.status).toBe(200);
  const saved = (await res.json()) as EntryReply;
  expect(saved.entries.map((e) => [e.name, e.aliases])).toStrictEqual([['Render', ['render.com', 'render hosting']], ['Medusa', ['Medusa']]]);
  expect(await names()).toStrictEqual(['Render', 'Medusa']);
});

test('PUT re-matches recent Articles and reports how many changed', async () => {
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO items (id, url, title, source, fetched_at, raw) VALUES (1, 'https://ex.com/1', 'Medusa store bug', 'S', ?, 'x')`)
    .bind(now).run();
  const saved = (await (await put({ entries: [{ name: 'Medusa', aliases: ['medusa'] }] })).json()) as EntryReply;
  expect(saved.rematched).toBe(1);
  const row = await env.DB.prepare('SELECT watch_hit FROM items WHERE id = 1').first<{ watch_hit: string | null }>();
  expect(row?.watch_hit).toBe('Medusa');
});

test('PUT rejects bad input with a message and keeps the old list', async () => {
  let res = await put({ entries: [] });
  expect(res.status).toBe(400);
  expect(((await res.json()) as ErrorReply).error).toBe('add at least one entry');
  res = await put({ entries: [{ name: 'a,b' }] });
  expect(((await res.json()) as ErrorReply).error).toBe('names cannot contain commas');
  res = await put('not json');
  expect(res.status).toBe(400);
  expect(((await res.json()) as ErrorReply).error).toBe('invalid JSON');
  expect(await names()).toStrictEqual(['php']);
});

test('other methods are not allowed', async () => {
  const res = await exports.default.fetch(new Request('http://x/api/watch', { method: 'DELETE' }));
  expect(res.status).toBe(405);
});
