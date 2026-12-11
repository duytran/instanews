import { test, expect } from 'vitest';
import { cleanDigest, summarizeBatch, writeDigest, type BriefArticle } from '../src/ai.ts';
import { aiFailing, aiReplying, makeEnv, type AiRequest } from './helpers/env.ts';

const items: BriefArticle[] = [
  { id: 1, title: 'Apache flaw', source: 'S', summary: 'Patch it.', severity: 'critical', watch_hit: 'apache' },
  { id: 2, title: 'Other', source: 'S', summary: 'Meh.', severity: 'low', watch_hit: null },
];

test('cleanDigest strips a copied leading #id but keeps the trailing citation', () => {
  const t = '- #12 [high] Apache flaw (The Hacker News): patch now. (#12)';
  expect(cleanDigest(t)).toBe('- Apache flaw: patch now. (#12)');
});

test('writeDigest gives the AI each article id and keeps only known citations', async () => {
  const seen: AiRequest[] = [];
  const reply = 'ACT NOW:\n- Patch Apache today (#1)\nWORTH KNOWING:\n- Something invented (#99)\n- Other story (#2)';
  const body = await writeDigest(makeEnv({ AI: aiReplying(reply, seen) }), items, 'apache');
  expect(body).toBe('ACT NOW:\n- Patch Apache today (#1)\nWORTH KNOWING:\n- Something invented\n- Other story (#2)');
  const [request] = seen;
  expect(request).toBeTruthy();
  expect(request.messages[1]?.content.startsWith('- #1 [critical] [WATCH: apache] Apache flaw (S): Patch it.')).toBeTruthy();
  expect(request.messages[0]?.content ?? '').toMatch(/\(#12\)/);
});

test('the titles-only fallback cites the right ids', async () => {
  const body = await writeDigest(makeEnv({ AI: aiFailing() }), items, 'apache');
  expect(body).toBe('ACT NOW:\n- Apache flaw (#1)\nWORTH KNOWING:\n- Other (#2)');
});

const AI_TOPIC = { name: 'AI', focus: 'Tools I use.', scale: 'importance' as const };

test('a non-security Topic is rated must-read / good-to-know / skip, and its prompt names the focus', async () => {
  const seen: AiRequest[] = [];
  const reply = '[{"i":0,"summary":"New model.","severity":"must-read","tags":["model"]},{"i":1,"summary":"Odd.","severity":"critical","tags":[]}]';
  const out = await summarizeBatch(makeEnv({ AI: aiReplying(reply, seen) }),
    [{ title: 'a', raw: null }, { title: 'b', raw: null }], AI_TOPIC);
  expect(out.map((s) => s.severity)).toStrictEqual(['must-read', 'good-to-know']);
  expect(seen[0]?.messages[0]?.content).toContain('Tools I use.');
});

test('the Brief prompt names the Topic', async () => {
  const seen: AiRequest[] = [];
  await writeDigest(makeEnv({ AI: aiReplying('ACT NOW:\n- A (#1)\nWORTH KNOWING:\n- B (#2) and some padding text', seen) }), items, 'claude', AI_TOPIC);
  expect(seen[0]?.messages[0]?.content).toContain('"AI"');
});
