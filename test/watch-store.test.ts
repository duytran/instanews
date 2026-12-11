import { test, expect } from 'vitest';
import { rematchRecent } from '../src/watch-store.ts';
import { makeEnv } from './helpers/env.ts';

async function addItem(
  env: Env, id: number, title: string, raw: string | null, watchHit: string | null, daysAgo = 0,
): Promise<void> {
  const fetched = new Date(Date.now() - daysAgo * 864e5).toISOString();
  await env.DB.prepare(
    `INSERT INTO items (id, url, title, source, fetched_at, raw, watch_hit) VALUES (?, ?, ?, 'S', ?, ?, ?)`)
    .bind(id, `https://ex.com/${id}`, title, fetched, raw, watchHit).run();
}
const hit = async (env: Env, id: number): Promise<string | null | undefined> =>
  (await env.DB.prepare('SELECT watch_hit FROM items WHERE id = ?').bind(id).first<{ watch_hit: string | null }>())?.watch_hit;

test('rematchRecent updates recent Articles only, and only the ones that change', async () => {
  const env = makeEnv();
  await addItem(env, 1, 'Render outage', 'status at render.com', null);          // should become Render
  await addItem(env, 2, 'Old render.com news', 'x', null, 10);                    // too old: untouched
  await addItem(env, 3, 'Plain story', 'nothing', 'php');                         // flag removed
  await addItem(env, 4, 'Medusa store bug', 'x', 'Medusa');                       // already right
  const entries = [{ name: 'Render', aliases: ['render.com'] }, { name: 'Medusa', aliases: ['medusa'] }];

  expect(await rematchRecent(env, entries)).toBe(2);
  expect(await hit(env, 1)).toBe('Render');
  expect(await hit(env, 2)).toBe(null);
  expect(await hit(env, 3)).toBe(null);
  expect(await hit(env, 4)).toBe('Medusa');
});

test('rematchRecent copes with an Article that has no Excerpt', async () => {
  const env = makeEnv();
  await addItem(env, 1, 'Medusa bug', null, null);
  expect(await rematchRecent(env, [{ name: 'Medusa', aliases: ['medusa'] }])).toBe(1);
  expect(await hit(env, 1)).toBe('Medusa');
});
