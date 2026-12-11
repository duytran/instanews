import { test, expect } from 'vitest';
import { validateTopics } from '../src/topic-config.ts';

const topic = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: null, name: 'AI', focus: 'Tools I use', sources: [{ name: 'OpenAI', url: 'https://openai.com/news/rss.xml' }],
  watch: [{ name: 'Claude', aliases: 'claude, anthropic' }], ...over,
});

test('a valid Topic is cleaned and accepted', () => {
  const r = validateTopics([topic({ name: '  AI  ' })], 5);
  expect(r.ok).toBe(true);
  if (r.ok) expect(r.topics[0]).toMatchObject({ name: 'AI', watch: [{ name: 'Claude', aliases: ['claude', 'anthropic'] }] });
});

test('a Source name defaults to its host, and a repeated address is kept once', () => {
  const r = validateTopics([topic({ sources: [
    { name: '', url: 'https://blog.example.com/feed' }, { name: 'dup', url: 'https://blog.example.com/feed' },
  ] })], 5);
  if (!r.ok) throw new Error(r.error);
  expect(r.topics[0]?.sources).toStrictEqual([{ name: 'blog.example.com', url: 'https://blog.example.com/feed' }]);
});

test.each([
  ['no topics', [], 5, /at least one topic/],
  ['too many topics', [topic(), topic({ name: 'B' })], 1, /at most 1 topics/],
  ['empty name', [topic({ name: ' ' })], 5, /name/],
  ['duplicate name', [topic(), topic()], 5, /duplicate topic/],
  ['not a web address', [topic({ sources: [{ name: 'x', url: 'ftp://x.test/f' }] })], 5, /web address/],
  ['a new Topic with no Source', [topic({ sources: [] })], 5, /at least one feed/],
  ['a long focus', [topic({ focus: 'x'.repeat(201) })], 5, /focus/],
  ['a Source name with a comma', [topic({ sources: [{ name: 'a,b', url: 'https://x.test/f' }] })], 5, /commas/],
])('rejects %s', (_label, input, max, message) => {
  const r = validateTopics(input, max);
  expect(r.ok).toBe(false);
  if (!r.ok) expect(r.error).toMatch(message);
});

test('an existing Topic may have no feeds (its built-in Source stays)', () => {
  expect(validateTopics([topic({ id: 3, sources: [] })], 5).ok).toBe(true);
});
