import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadWatch, saveWatch, rematchRecent } from '../src/watch-store.ts';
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

test('loadWatch seeds from WATCH_KEYWORDS while the table is empty', async () => {
  const env = makeEnv({ WATCH_KEYWORDS: 'php, node.js' });
  assert.deepEqual(await loadWatch(env), [
    { id: null, name: 'php', aliases: ['php'] },
    { id: null, name: 'node.js', aliases: ['node.js'] },
  ]);
});

test('saved entries replace the seed, keep their order, and a later save replaces them', async () => {
  const env = makeEnv({ WATCH_KEYWORDS: 'php' });
  await saveWatch(env, [
    { name: 'Render', aliases: ['render.com', 'render hosting'] },
    { name: 'Medusa', aliases: ['medusa'] },
  ]);
  const got = await loadWatch(env);
  assert.deepEqual(got.map((e) => [e.name, e.aliases]), [
    ['Render', ['render.com', 'render hosting']],
    ['Medusa', ['medusa']],
  ]);
  assert.ok(got.every((e) => Number.isInteger(e.id)));

  await saveWatch(env, [{ name: 'Node.js', aliases: ['node.js'] }]);
  assert.deepEqual((await loadWatch(env)).map((e) => e.name), ['Node.js']);
});

test('rematchRecent updates recent Articles only, and only the ones that change', async () => {
  const env = makeEnv();
  await addItem(env, 1, 'Render outage', 'status at render.com', null);          // should become Render
  await addItem(env, 2, 'Old render.com news', 'x', null, 10);                    // too old: untouched
  await addItem(env, 3, 'Plain story', 'nothing', 'php');                         // flag removed
  await addItem(env, 4, 'Medusa store bug', 'x', 'Medusa');                       // already right
  const entries = [{ name: 'Render', aliases: ['render.com'] }, { name: 'Medusa', aliases: ['medusa'] }];

  assert.equal(await rematchRecent(env, entries), 2);
  assert.equal(await hit(env, 1), 'Render');
  assert.equal(await hit(env, 2), null);
  assert.equal(await hit(env, 3), null);
  assert.equal(await hit(env, 4), 'Medusa');
});

test('rematchRecent copes with an Article that has no Excerpt', async () => {
  const env = makeEnv();
  await addItem(env, 1, 'Medusa bug', null, null);
  assert.equal(await rematchRecent(env, [{ name: 'Medusa', aliases: ['medusa'] }]), 1);
  assert.equal(await hit(env, 1), 'Medusa');
});
