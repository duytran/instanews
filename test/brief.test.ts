import { test, expect } from 'vitest';
import { splitCitation, keepKnownCitations, citationsToUrls, parseBrief } from '../shared/brief.ts';

test('splitCitation separates the text from the first citation', () => {
  expect(splitCitation('Patch Apache now (#12)')).toStrictEqual({ text: 'Patch Apache now', id: 12 });
  expect(splitCitation('No citation here')).toStrictEqual({ text: 'No citation here', id: null });
  expect(splitCitation('Two ids (#3, #4)')).toStrictEqual({ text: 'Two ids', id: 3 });
});

test('keepKnownCitations keeps known ids and drops invented ones', () => {
  const body = '- A (#1)\n- B (#99)\n- C (#2, #1)\n- D';
  expect(keepKnownCitations(body, new Set([1, 2]))).toBe('- A (#1)\n- B\n- C (#2)\n- D');
});

test('keepKnownCitations moves a mid-line citation to the end', () => {
  expect(keepKnownCitations('- Apache (#1) is hit.', new Set([1]))).toBe('- Apache is hit. (#1)');
});

test('citationsToUrls swaps citations for urls and drops unresolved ones', () => {
  const urls = new Map([[1, 'https://ex.com/a']]);
  expect(citationsToUrls('- A (#1)\n- B (#9)', urls)).toBe('- A https://ex.com/a\n- B');
});

test('parseBrief returns sections with cited lines', () => {
  const body = 'ACT NOW:\n- [critical] Patch Apache (#1)\nWORTH KNOWING:\n- **Other** story (#2)\n- plain';
  expect(parseBrief(body)).toStrictEqual([
    { title: 'ACT NOW', lines: [{ text: 'Patch Apache', id: 1 }] },
    { title: 'WORTH KNOWING', lines: [{ text: 'Other story', id: 2 }, { text: 'plain', id: null }] },
  ]);
});

test('parseBrief keeps text that follows a heading on the same line', () => {
  const [act] = parseBrief('ACT NOW: Nothing urgent.\nWORTH KNOWING:\n- X');
  expect(act.lines).toStrictEqual([{ text: 'Nothing urgent.', id: null }]);
});
