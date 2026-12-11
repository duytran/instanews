import { test, expect } from 'vitest';
import * as workerModule from '../src/index.ts';
import { DIGEST_STEP } from '../src/sources.ts';
import { exports } from 'cloudflare:workers';
import { aiReplying, makeEnv, present } from './helpers/env.ts';

const { runStep } = workerModule;

async function seedArticle(env: Env, id: number, title: string, severity: string): Promise<void> {
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO items (id, url, title, source, published, fetched_at, summary, severity)
     VALUES (?, ?, ?, 'S', ?, ?, 'Summary.', ?)`).bind(id, `https://ex.com/${id}`, title, now, now, severity).run();
}

const BRIEF = 'ACT NOW:\n- Patch Apache today\nWORTH KNOWING:\n- Something else happened';

test('the Brief step stores a Brief written from recent summarized Articles', async () => {
  const env = makeEnv({ AI: aiReplying(BRIEF) });
  await seedArticle(env, 1, 'Apache flaw', 'critical');
  await seedArticle(env, 2, 'Other', 'low');

  const r = await runStep(env, DIGEST_STEP);
  const brief = present(r.digestObj, 'a Brief');

  expect(r.next).toBe(null);
  expect(brief.count).toBe(2);
  expect(brief.body).toBe(BRIEF);
  const stored = await env.DB.prepare('SELECT body, item_count FROM digests WHERE day = ?')
    .bind(brief.day).first();
  expect(stored).toStrictEqual({ body: BRIEF, item_count: 2 });
});

test('the Brief step says so on a day with no stories', async () => {
  const env = makeEnv();
  const r = await runStep(env, DIGEST_STEP);
  const brief = present(r.digestObj, 'a Brief');
  expect(brief.count).toBe(0);
  expect(brief.body).toMatch(/Nothing urgent/);
});

test('the read API returns the latest Brief', async () => {
  const env = makeEnv({ AI: aiReplying(BRIEF) });
  await seedArticle(env, 1, 'Apache flaw', 'critical');
  const digestObj = present((await runStep(env, DIGEST_STEP)).digestObj, 'a Brief');

  const res = await exports.default.fetch(new Request('http://x/api/digest'));

  expect(res.status).toBe(200);
  const j = (await res.json()) as { digest: { body: string }; days: unknown[] };
  expect(j.digest.body).toBe(BRIEF);
  expect(j.days).toStrictEqual([{ day: digestObj.day, item_count: 1 }]);
});

test('running a step over the API needs the admin token', async () => {
  const env = makeEnv();
  const res = await exports.default.fetch(new Request(`http://x/api/run?step=${DIGEST_STEP}`, { method: 'POST' }));
  expect(res.status).toBe(401);
});

test('the Worker module exports only functions and the handler (Cloudflare rejects other named exports)', () => {
  for (const [name, value] of Object.entries(workerModule)) {
    if (name === 'default') continue;
    expect(typeof value).toBe('function');
  }
});
