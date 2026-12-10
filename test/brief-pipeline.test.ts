import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runStep, telegramText } from '../src/index.ts';
import { DIGEST_STEP } from '../src/sources.ts';
import { aiReplying, makeEnv } from './helpers/env.ts';

async function seedArticle(env: Env, id: number, url: string, title: string, severity: string): Promise<void> {
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO items (id, url, title, source, published, fetched_at, summary, severity)
     VALUES (?, ?, ?, 'S', ?, ?, 'Summary.', ?)`).bind(id, url, title, now, now, severity).run();
}

test('the Brief step stores only known citations and returns the Article urls', async () => {
  const reply = 'ACT NOW:\n- Patch Apache (#1)\nWORTH KNOWING:\n- Invented story (#99)\n- Other (#2)';
  const env = makeEnv({ AI: aiReplying(reply) });
  await seedArticle(env, 1, 'https://ex.com/a', 'Apache flaw', 'critical');
  await seedArticle(env, 2, 'https://ex.com/b', 'Other', 'low');

  const { digestObj } = await runStep(env, DIGEST_STEP);
  assert.ok(digestObj);

  assert.equal(digestObj.body,
    'ACT NOW:\n- Patch Apache (#1)\nWORTH KNOWING:\n- Invented story\n- Other (#2)');
  assert.equal(digestObj.urls.get(1), 'https://ex.com/a');
  assert.equal(digestObj.urls.get(2), 'https://ex.com/b');
  const stored = await env.DB.prepare('SELECT body FROM digests WHERE day = ?').bind(digestObj.day).first<{ body: string }>();
  assert.equal(stored?.body, digestObj.body);

  const text = telegramText(digestObj, 'https://app.example');
  assert.match(text, /- Patch Apache https:\/\/ex\.com\/a/);
  assert.doesNotMatch(text, /\(#\d+\)/);
  assert.match(text, /https:\/\/app\.example$/);
});
