import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as workerModule from '../src/index.ts';
import { DIGEST_STEP } from '../src/sources.ts';
import { aiReplying, makeEnv } from './helpers/env.ts';

const worker = workerModule.default;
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
  assert.ok(r.digestObj);

  assert.equal(r.next, null);
  assert.equal(r.digestObj.count, 2);
  assert.equal(r.digestObj.body, BRIEF);
  const stored = await env.DB.prepare('SELECT body, item_count FROM digests WHERE day = ?')
    .bind(r.digestObj.day).first();
  assert.deepEqual(stored, { body: BRIEF, item_count: 2 });
});

test('the Brief step says so on a day with no stories', async () => {
  const env = makeEnv();
  const r = await runStep(env, DIGEST_STEP);
  assert.ok(r.digestObj);
  assert.equal(r.digestObj.count, 0);
  assert.match(r.digestObj.body, /Nothing urgent/);
});

test('the read API returns the latest Brief', async () => {
  const env = makeEnv({ AI: aiReplying(BRIEF) });
  await seedArticle(env, 1, 'Apache flaw', 'critical');
  const { digestObj } = await runStep(env, DIGEST_STEP);
  assert.ok(digestObj);

  const res = await worker.fetch(new Request('http://x/api/digest'), env);

  assert.equal(res.status, 200);
  const j = (await res.json()) as { digest: { body: string }; days: unknown[] };
  assert.equal(j.digest.body, BRIEF);
  assert.deepEqual(j.days, [{ day: digestObj.day, item_count: 1 }]);
});

test('running a step over the API needs the admin token', async () => {
  const env = makeEnv();
  const res = await worker.fetch(new Request(`http://x/api/run?step=${DIGEST_STEP}`, { method: 'POST' }), env);
  assert.equal(res.status, 401);
});

test('the Worker module exports only functions and the handler (Cloudflare rejects other named exports)', () => {
  for (const [name, value] of Object.entries(workerModule)) {
    if (name === 'default') continue;
    assert.equal(typeof value, 'function', `named export "${name}" must be a function`);
  }
});
