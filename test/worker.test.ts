import { test, expect } from 'vitest';
import * as workerModule from '../src/index.ts';
import { exports } from 'cloudflare:workers';
import { ensureSeeded, saveTopics } from '../src/topics.ts';
import { aiReplying, makeEnv, present } from './helpers/env.ts';
import { rss, serveFeeds, restoreFetch } from './helpers/feeds.ts';
import type { DigestReply } from '../shared/types.ts';

const { runStep } = workerModule;

async function securityId(env: Env): Promise<number> {
  await ensureSeeded(env);
  const row = await env.DB.prepare("SELECT id FROM topics WHERE slug = 'security'").first<{ id: number }>();
  return present(row, 'the Security topic').id;
}

async function seedArticle(env: Env, topicId: number, id: number, title: string, severity: string): Promise<void> {
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO items (id, url, title, source, published, fetched_at, summary, severity, topic_id)
     VALUES (?, ?, ?, 'S', ?, ?, 'Summary.', ?, ?)`).bind(id, `https://ex.com/${id}`, title, now, now, severity, topicId).run();
}

const BRIEF = 'ACT NOW:\n- Patch Apache today (#1)\nWORTH KNOWING:\n- Something else happened (#2)';

test('the digest phase stores a section per Topic, and the read API returns them', async () => {
  const env = makeEnv({ AI: aiReplying(BRIEF) });
  const sec = await securityId(env);
  await seedArticle(env, sec, 1, 'Apache flaw', 'critical');
  await seedArticle(env, sec, 2, 'Other', 'low');

  const r = await runStep(env, 'digest');
  expect(r).toMatchObject({ phase: 'digest', count: 2, remaining: 0 });

  const res = await exports.default.fetch(new Request('http://x/api/digest'));
  expect(res.status).toBe(200);
  const j = (await res.json()) as DigestReply;
  expect(j.digest?.item_count).toBe(2);
  expect(j.sections.map((s) => s.topic.name)).toStrictEqual(['Security', 'AI']);
  expect(present(j.sections[0]).body).toBe(BRIEF);
  expect(present(j.sections[1]).body).toMatch(/Nothing urgent/);
  expect(j.days).toStrictEqual([{ day: r.day, item_count: 2 }]);
});

test('citations to unknown Articles are removed from the stored Brief', async () => {
  const reply = 'ACT NOW:\n- Patch Apache (#1)\nWORTH KNOWING:\n- Invented story (#99)\n- Other (#2)';
  const env = makeEnv({ AI: aiReplying(reply) });
  const sec = await securityId(env);
  await seedArticle(env, sec, 1, 'Apache flaw', 'critical');
  await seedArticle(env, sec, 2, 'Other', 'low');
  const r = await runStep(env, 'digest');
  const row = await env.DB.prepare('SELECT body FROM brief_sections WHERE day = ? AND topic_id = ?')
    .bind(r.day, sec).first<{ body: string }>();
  expect(row?.body).toBe('ACT NOW:\n- Patch Apache (#1)\nWORTH KNOWING:\n- Invented story\n- Other (#2)');
});

test('a Brief from before Topics is shown as the Security section', async () => {
  const env = makeEnv();
  await env.DB.prepare("INSERT INTO digests (day, body, item_count, created_at) VALUES ('2026-12-01', 'ACT NOW:\nNothing urgent.', 3, 'x')").run();
  const j = (await (await exports.default.fetch(new Request('http://x/api/digest'))).json()) as DigestReply;
  expect(j.sections).toHaveLength(1);
  expect(j.sections[0]).toMatchObject({ topic: { name: 'Security' }, item_count: 3 });
});

test('the collect phase reports what is left, and reset starts the day again', async () => {
  const env = makeEnv();
  await saveTopics(env, [{ id: null, name: 'T', focus: '', watch: [],
    sources: [{ name: 'A', url: 'https://a.test/feed' }, { name: 'B', url: 'https://b.test/feed' }] }]);
  serveFeeds({ 'https://a.test/feed': rss([]), 'https://b.test/feed': rss([]) });
  try {
    expect(await runStep(env, 'collect')).toMatchObject({ phase: 'collect', source: 'A', remaining: 1 });
    expect(await runStep(env, 'collect')).toMatchObject({ source: 'B', remaining: 0 });
    expect((await runStep(env, 'collect')).source).toBeUndefined();
    expect(await runStep(env, 'collect', true)).toMatchObject({ source: 'A', remaining: 1 });
  } finally { restoreFetch(); }
});

const post = (query: string, token?: string): Promise<Response> =>
  exports.default.fetch(new Request(`http://x/api/run?${query}`, {
    method: 'POST', headers: token ? { authorization: `Bearer ${token}` } : {} }));

test('running a step over the API needs the admin token and a known phase', async () => {
  expect((await post('phase=digest')).status).toBe(401);
  expect((await post('phase=digest', 'wrong')).status).toBe(401);
  expect((await post('phase=nope', 'secret')).status).toBe(400);
});

test('the Worker module exports only functions and the handler (Cloudflare rejects other named exports)', () => {
  for (const [name, value] of Object.entries(workerModule)) {
    if (name === 'default') continue;
    expect(typeof value).toBe('function');
  }
});
