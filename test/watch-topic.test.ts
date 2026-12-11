import { test, expect } from 'vitest';
import { loadWatch, rematchRecent, watchStatements } from '../src/watch-store.ts';
import { makeEnv } from './helpers/env.ts';

async function topic(env: Env, slug: string): Promise<number> {
  const r = await env.DB.prepare('INSERT INTO topics (slug, name, position) VALUES (?, ?, 0)').bind(slug, slug).run();
  return r.meta.last_row_id;
}

test("each Topic keeps its own Watch list, in order", async () => {
  const env = makeEnv();
  const a = await topic(env, 'a');
  const b = await topic(env, 'b');
  await env.DB.batch(watchStatements(env, a, [{ name: 'Render', aliases: ['render.com'] }, { name: 'Node', aliases: ['node.js', 'nodejs'] }]));
  await env.DB.batch(watchStatements(env, b, [{ name: 'Claude', aliases: ['claude'] }]));
  expect((await loadWatch(env, a)).map((e) => [e.name, e.aliases])).toStrictEqual([
    ['Render', ['render.com']], ['Node', ['node.js', 'nodejs']],
  ]);
  expect((await loadWatch(env, b)).map((e) => e.name)).toStrictEqual(['Claude']);
  await env.DB.batch(watchStatements(env, a, [{ name: 'PHP', aliases: ['php'] }]));
  expect((await loadWatch(env, a)).map((e) => e.name)).toStrictEqual(['PHP']);
  expect((await loadWatch(env, b)).map((e) => e.name)).toStrictEqual(['Claude']);
});

test("rematching a Topic only changes that Topic's Articles", async () => {
  const env = makeEnv();
  const a = await topic(env, 'a');
  const b = await topic(env, 'b');
  const now = new Date().toISOString();
  const ins = env.DB.prepare("INSERT INTO items (url, title, source, fetched_at, topic_id) VALUES (?, 'Claude ships', 's', ?, ?)");
  await env.DB.batch([ins.bind('https://x.test/1', now, a), ins.bind('https://x.test/2', now, b)]);
  const changed = await rematchRecent(env, [{ name: 'Claude', aliases: ['claude'] }], a);
  expect(changed).toBe(1);
  const { results } = await env.DB.prepare('SELECT url, watch_hit FROM items ORDER BY url').all();
  expect(results).toStrictEqual([
    { url: 'https://x.test/1', watch_hit: 'Claude' },
    { url: 'https://x.test/2', watch_hit: null },
  ]);
});
