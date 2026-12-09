import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitCitation, keepKnownCitations, citationsToUrls, parseBrief } from '../public/brief.js';

test('splitCitation separates the text from the first citation', () => {
  assert.deepEqual(splitCitation('Patch Apache now (#12)'), { text: 'Patch Apache now', id: 12 });
  assert.deepEqual(splitCitation('No citation here'), { text: 'No citation here', id: null });
  assert.deepEqual(splitCitation('Two ids (#3, #4)'), { text: 'Two ids', id: 3 });
});

test('keepKnownCitations keeps known ids and drops invented ones', () => {
  const body = '- A (#1)\n- B (#99)\n- C (#2, #1)\n- D';
  assert.equal(
    keepKnownCitations(body, new Set([1, 2])),
    '- A (#1)\n- B\n- C (#2)\n- D');
});

test('keepKnownCitations moves a mid-line citation to the end', () => {
  assert.equal(keepKnownCitations('- Apache (#1) is hit.', new Set([1])), '- Apache is hit. (#1)');
});

test('citationsToUrls swaps citations for urls and drops unresolved ones', () => {
  const urls = new Map([[1, 'https://ex.com/a']]);
  assert.equal(citationsToUrls('- A (#1)\n- B (#9)', urls), '- A https://ex.com/a\n- B');
});

test('parseBrief returns sections with cited lines', () => {
  const body = 'ACT NOW:\n- [critical] Patch Apache (#1)\nWORTH KNOWING:\n- **Other** story (#2)\n- plain';
  assert.deepEqual(parseBrief(body), [
    { title: 'ACT NOW', lines: [{ text: 'Patch Apache', id: 1 }] },
    { title: 'WORTH KNOWING', lines: [{ text: 'Other story', id: 2 }, { text: 'plain', id: null }] },
  ]);
});

test('parseBrief keeps text that follows a heading on the same line', () => {
  const [act] = parseBrief('ACT NOW: Nothing urgent.\nWORTH KNOWING:\n- X');
  assert.deepEqual(act.lines, [{ text: 'Nothing urgent.', id: null }]);
});
