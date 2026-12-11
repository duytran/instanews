import { test, expect } from 'vitest';
import { compileWatch, matchWatch, entriesFromKeywords, validateEntries } from '../src/watch.ts';

const stack = [
  { name: 'PHP', aliases: ['php'] },
  { name: 'Node.js', aliases: ['node.js', 'nodejs', 'node js'] },
  { name: 'Render', aliases: ['render.com', 'render hosting'] },
];

test('matches whole words only', () => {
  expect(matchWatch(stack, 'New PHP 8 flaw')).toBe('PHP');
  expect(matchWatch(stack, 'phpunit tests and phishing wave')).toBe(null);
  expect(matchWatch(stack, 'Is (php) safe?')).toBe('PHP');
});

test('any alias matches, and the entry name is reported, not the alias', () => {
  expect(matchWatch(stack, 'A nodejs worm')).toBe('Node.js');
  expect(matchWatch(stack, 'The Node.js runtime and PHP')).toBe('PHP,Node.js');
  expect(matchWatch(stack, 'Outage at render.com today')).toBe('Render');
});

test('an ambiguous word does not match an entry that uses a specific alias', () => {
  expect(matchWatch(stack, 'A browser render bug')).toBe(null);
});

test('a compiled matcher can be reused', () => {
  const match = compileWatch(stack);
  expect(match('PHP')).toBe('PHP');
  expect(match('PHP')).toBe('PHP');
  expect(match('nothing here')).toBe(null);
});

test('entriesFromKeywords seeds one entry per keyword', () => {
  expect(entriesFromKeywords(' php, Node.js ,PHP,, ')).toStrictEqual([
    { id: null, name: 'php', aliases: ['php'] },
    { id: null, name: 'Node.js', aliases: ['Node.js'] },
  ]);
  expect(entriesFromKeywords('')).toStrictEqual([]);
});

test('validateEntries accepts arrays and comma strings and defaults aliases to the name', () => {
  const r = validateEntries([
    { name: ' Node.js ', aliases: ['node.js', ' nodejs ', ''] },
    { name: 'Render', aliases: 'render.com, render hosting' },
    { name: 'Medusa' },
  ]);
  expect(r).toStrictEqual({
    ok: true,
    entries: [
      { name: 'Node.js', aliases: ['node.js', 'nodejs'] },
      { name: 'Render', aliases: ['render.com', 'render hosting'] },
      { name: 'Medusa', aliases: ['Medusa'] },
    ],
  });
});

test('validateEntries enforces the limits', () => {
  const err = (input: unknown): string | undefined => {
    const r = validateEntries(input);
    return r.ok ? undefined : r.error;
  };
  expect(err([])).toBe('add at least one entry');
  expect(err('x')).toBe('add at least one entry');
  expect(err(Array.from({ length: 31 }, (_, i) => ({ name: `n${i}` })))).toBe('at most 30 entries');
  expect(err([{ name: '  ' }])).toBe('each name must be 1-40 characters');
  expect(err([{ name: 'x'.repeat(41) }])).toBe('each name must be 1-40 characters');
  expect(err([{ name: 'a,b' }])).toBe('names cannot contain commas');
  expect(err([{ name: 'PHP' }, { name: 'php' }])).toBe('duplicate name: php');
  expect(err([{ name: 'A', aliases: Array.from({ length: 11 }, (_, i) => `a${i}`) }])).toBe('at most 10 aliases per entry');
  expect(err([{ name: 'A', aliases: ['x'.repeat(41)] }])).toBe('each alias must be 1-40 characters');
  expect(err([{ name: 'A', aliases: ['a,b'] }])).toBe('aliases cannot contain commas');
});
