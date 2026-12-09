import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanDigest, writeDigest } from '../src/ai.js';

const items = [
  { id: 1, title: 'Apache flaw', source: 'S', summary: 'Patch it.', severity: 'critical', watch_hit: 'apache' },
  { id: 2, title: 'Other', source: 'S', summary: 'Meh.', severity: 'low', watch_hit: null },
];
const envReplying = (response, seen) => ({
  AI_MODEL: 'test-model',
  AI: { run: async (_model, req) => { seen?.push(req); return { response }; } },
});

test('cleanDigest strips a copied leading #id but keeps the trailing citation', () => {
  const t = '- #12 [high] Apache flaw (The Hacker News): patch now. (#12)';
  assert.equal(cleanDigest(t), '- Apache flaw: patch now. (#12)');
});

test('writeDigest gives the AI each article id and keeps only known citations', async () => {
  const seen = [];
  const reply = 'ACT NOW:\n- Patch Apache today (#1)\nWORTH KNOWING:\n- Something invented (#99)\n- Other story (#2)';
  const body = await writeDigest(envReplying(reply, seen), items, 'apache');
  assert.equal(body,
    'ACT NOW:\n- Patch Apache today (#1)\nWORTH KNOWING:\n- Something invented\n- Other story (#2)');
  assert.ok(seen[0].messages[1].content.startsWith('- #1 [critical] [WATCH: apache] Apache flaw (S): Patch it.'));
  assert.match(seen[0].messages[0].content, /\(#12\)/);
});

test('the titles-only fallback cites the right ids', async () => {
  const env = { AI_MODEL: 'm', AI: { run: async () => { throw new Error('down'); } } };
  const body = await writeDigest(env, items, 'apache');
  assert.equal(body, 'ACT NOW:\n- Apache flaw (#1)\nWORTH KNOWING:\n- Other (#2)');
});
