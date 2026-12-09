import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileWatch, matchWatch, entriesFromKeywords, validateEntries } from '../src/watch.ts';

const stack = [
  { name: 'PHP', aliases: ['php'] },
  { name: 'Node.js', aliases: ['node.js', 'nodejs', 'node js'] },
  { name: 'Render', aliases: ['render.com', 'render hosting'] },
];

test('matches whole words only', () => {
  assert.equal(matchWatch(stack, 'New PHP 8 flaw'), 'PHP');
  assert.equal(matchWatch(stack, 'phpunit tests and phishing wave'), null);
  assert.equal(matchWatch(stack, 'Is (php) safe?'), 'PHP');
});

test('any alias matches, and the entry name is reported, not the alias', () => {
  assert.equal(matchWatch(stack, 'A nodejs worm'), 'Node.js');
  assert.equal(matchWatch(stack, 'The Node.js runtime and PHP'), 'PHP,Node.js');
  assert.equal(matchWatch(stack, 'Outage at render.com today'), 'Render');
});

test('an ambiguous word does not match an entry that uses a specific alias', () => {
  assert.equal(matchWatch(stack, 'A browser render bug'), null);
});

test('a compiled matcher can be reused', () => {
  const match = compileWatch(stack);
  assert.equal(match('PHP'), 'PHP');
  assert.equal(match('PHP'), 'PHP');
  assert.equal(match('nothing here'), null);
});

test('entriesFromKeywords seeds one entry per keyword', () => {
  assert.deepEqual(entriesFromKeywords(' php, Node.js ,PHP,, '), [
    { id: null, name: 'php', aliases: ['php'] },
    { id: null, name: 'Node.js', aliases: ['Node.js'] },
  ]);
  assert.deepEqual(entriesFromKeywords(''), []);
});

test('validateEntries accepts arrays and comma strings and defaults aliases to the name', () => {
  const r = validateEntries([
    { name: ' Node.js ', aliases: ['node.js', ' nodejs ', ''] },
    { name: 'Render', aliases: 'render.com, render hosting' },
    { name: 'Medusa' },
  ]);
  assert.deepEqual(r, {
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
  assert.equal(err([]), 'add at least one entry');
  assert.equal(err('x'), 'add at least one entry');
  assert.equal(err(Array.from({ length: 31 }, (_, i) => ({ name: `n${i}` }))), 'at most 30 entries');
  assert.equal(err([{ name: '  ' }]), 'each name must be 1-40 characters');
  assert.equal(err([{ name: 'x'.repeat(41) }]), 'each name must be 1-40 characters');
  assert.equal(err([{ name: 'a,b' }]), 'names cannot contain commas');
  assert.equal(err([{ name: 'PHP' }, { name: 'php' }]), 'duplicate name: php');
  assert.equal(err([{ name: 'A', aliases: Array.from({ length: 11 }, (_, i) => `a${i}`) }]),
    'at most 10 aliases per entry');
  assert.equal(err([{ name: 'A', aliases: ['x'.repeat(41)] }]), 'each alias must be 1-40 characters');
  assert.equal(err([{ name: 'A', aliases: ['a,b'] }]), 'aliases cannot contain commas');
});
