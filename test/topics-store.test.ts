import { test, expect } from 'vitest';
import { ensureSeeded, loadTopics, nextSource, remainingSources, markCollected, resetCollected, saveTopics } from '../src/topics.ts';
import { makeEnv, present } from './helpers/env.ts';

test('the first load seeds Security and AI with their Sources, once', async () => {
  const env = makeEnv({ WATCH_KEYWORDS: 'php,nginx' });
  await ensureSeeded(env);
  await ensureSeeded(env);
  const topics = await loadTopics(env);
  expect(topics.map((t) => [t.name, t.scale])).toStrictEqual([['Security', 'severity'], ['AI', 'importance']]);
  const security = present(topics[0]);
  expect(security.sources.at(-1)).toMatchObject({ name: 'CISA KEV', kind: 'cisa' });
  expect(security.watch.map((w) => w.name)).toStrictEqual(['php', 'nginx']);
  expect(present(topics[1]).sources.map((s) => s.name)).toContain('OpenAI');
});

test('seeding gives existing Articles and Watch entries to Security', async () => {
  const env = makeEnv();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO items (url, title, source, fetched_at) VALUES ('https://a.test/1', 't', 's', 'x')"),
    env.DB.prepare("INSERT INTO watch_entries (name, aliases, position) VALUES ('Render', 'render.com', 0)"),
  ]);
  await ensureSeeded(env);
  const security = present((await loadTopics(env))[0]);
  expect(security.watch.map((w) => w.name)).toStrictEqual(['Render']);
  const row = await env.DB.prepare('SELECT topic_id FROM items').first<{ topic_id: number }>();
  expect(row?.topic_id).toBe(security.id);
});

test('nextSource walks the Sources in order and skips those collected today', async () => {
  const env = makeEnv();
  await ensureSeeded(env);
  const total = await remainingSources(env, '2026-12-11');
  const first = present(await nextSource(env, '2026-12-11'));
  expect(first.topic.name).toBe('Security');
  await markCollected(env, first.id, '2026-12-11', true);
  expect(await remainingSources(env, '2026-12-11')).toBe(total - 1);
  expect(present(await nextSource(env, '2026-12-11')).id).not.toBe(first.id);
  expect(present(await nextSource(env, '2026-12-12')).id).toBe(first.id);
  await resetCollected(env);
  expect(await remainingSources(env, '2026-12-11')).toBe(total);
});

test('a failed Source counts once per morning in fail_streak', async () => {
  const env = makeEnv();
  await ensureSeeded(env);
  const src = present(await nextSource(env, '2026-12-11'));
  const streak = async (): Promise<number | undefined> =>
    (await env.DB.prepare('SELECT fail_streak FROM sources WHERE id = ?').bind(src.id).first<{ fail_streak: number }>())?.fail_streak;
  await markCollected(env, src.id, '2026-12-11', false);
  await markCollected(env, src.id, '2026-12-11', false);
  await markCollected(env, src.id, '2026-12-12', false);
  expect(await streak()).toBe(2);
  await markCollected(env, src.id, '2026-12-13', true);
  expect(await streak()).toBe(0);
});

test('a failure while seeding seeds nothing, so the next request starts again', async () => {
  const real = makeEnv();
  // A database that rejects one of the statements, as an unmigrated database would.
  const failing = {
    ...real,
    DB: new Proxy(real.DB, {
      get(target, prop) {
        if (prop !== 'prepare') return Reflect.get(target, prop).bind?.(target) ?? Reflect.get(target, prop);
        return (sql: string) => target.prepare(sql.startsWith('UPDATE watch_entries') ? 'UPDATE no_such_table SET x = 1' : sql);
      },
    }),
  } as Env;
  await expect(ensureSeeded(failing)).rejects.toThrow();
  const n = await real.DB.prepare('SELECT COUNT(*) AS n FROM topics').first<{ n: number }>();
  expect(n?.n).toBe(0);
  await ensureSeeded(real);
  expect((await loadTopics(real)).map((t) => t.name)).toStrictEqual(['Security', 'AI']);
});

test('removing a starter Topic is permanent: it is not seeded again', async () => {
  const env = makeEnv();
  await ensureSeeded(env);
  const security = present((await loadTopics(env))[0]);
  await saveTopics(env, [{ id: security.id, name: 'Security', focus: '', sources: [], watch: [] }]);
  expect((await loadTopics(env)).map((t) => t.name)).toStrictEqual(['Security']);
});
