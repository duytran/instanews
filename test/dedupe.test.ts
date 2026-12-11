import { test, expect } from 'vitest';
import { canonicalUrl, titleKey } from '../src/dedupe.ts';

test('canonicalUrl drops tracking parameters, fragments, www and a trailing slash', () => {
  expect(canonicalUrl('https://www.ex.com/a/b/?utm_source=x&id=7#top')).toBe('https://ex.com/a/b?id=7');
  expect(canonicalUrl('https://ex.com/')).toBe('https://ex.com/');
  expect(canonicalUrl('not a url')).toBe('not a url');
});

test('titleKey ignores case, punctuation and a trailing publisher name', () => {
  expect(titleKey('F5 warns of BIG-IP zero-days - BleepingComputer')).toBe(titleKey('F5 warns of BIG-IP zero-days!'));
  expect(titleKey('Hello | The Record')).toBe('hello');
  expect(titleKey('A: b')).not.toBe(titleKey('A c'));
});
