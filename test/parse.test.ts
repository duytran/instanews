import { test, expect } from 'vitest';
import { feedTitle, parseFeed, parseKev, stripHtml } from '../src/feeds.ts';

test('parses RSS items', () => {
  const xml = `<rss><channel><item><title><![CDATA[Big &amp; bad bug]]></title>
    <link>https://ex.com/a</link><pubDate>Mon, 07 Dec 2026 10:00:00 GMT</pubDate>
    <description>&lt;p&gt;Patch &lt;b&gt;now&lt;/b&gt;&lt;/p&gt;</description></item></channel></rss>`;
  const [it] = parseFeed(xml, 'X');
  expect(it.title).toBe('Big & bad bug');
  expect(it.url).toBe('https://ex.com/a');
  expect(it.raw).toBe('Patch now');
  expect(it.published).toBe('2026-12-07T10:00:00.000Z');
});

test('parses Atom entries', () => {
  const xml = `<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Hi</title>
    <link rel="alternate" href="https://ex.com/b"/><updated>2026-12-06T00:00:00Z</updated>
    <summary>Sum</summary></entry></feed>`;
  const [it] = parseFeed(xml, 'Y');
  expect(it.url).toBe('https://ex.com/b');
  expect(it.raw).toBe('Sum');
});

test('parses truncated KEV json', () => {
  const text = `{"title":"x","vulnerabilities":[{"cveID":"CVE-2026-1","vendorProject":"Acme","product":"Web",
    "vulnerabilityName":"RCE","dateAdded":"2026-12-05","shortDescription":"Bad.","requiredAction":"Patch.",
    "dueDate":"2026-12-26","knownRansomwareCampaignUse":"Known","notes":"","cwes":["CWE-78"]},
    {"cveID":"CVE-2020-2","vendorProject":"Old","product":"Thing","vulnerabilityName":"Old","dateAdded":"2020-01-01",
    "shortDescription":"","requiredAction":"","dueDate":"","knownRansomwareCampaignUse":"Unknown","notes":"","cwes":[]},{"cveID":"CVE-tru`;
  const out = parseKev(text, '2026-12-04T00:00:00Z');
  expect(out.length).toBe(1);
  expect(out[0].title).toMatch(/CVE-2026-1/);
  expect(out[0].raw).toMatch(/ransomware/);
});

test('stripHtml handles double-encoded entities', () => {
  expect(stripHtml('&amp;lt;b&amp;gt;x&amp;lt;/b&amp;gt; &#8217;')).toBe('x ’');
});

import { extractJsonArray, cleanDigest } from '../src/ai.ts';

test('salvages objects from broken AI JSON', () => {
  const txt = '[\n {"i":0,"summary":"a","tags":["x"]},\n {"i":1,"summary":"b "bad" quote"},\n {"i":2,"summary":"c"}';
  expect((extractJsonArray(txt) ?? []).map((o) => (o as { i: number }).i)).toStrictEqual([0, 2]);
});

test('cleans copied labels from the brief', () => {
  const t = '- [critical] [WATCH: apache] Apache flaw (The Hacker News): patch now.';
  expect(cleanDigest(t)).toBe('- Apache flaw: patch now.');
});

test('feedTitle reads the feed title, not an item title', () => {
  expect(feedTitle('<rss><channel><title>The Hacker News</title><item><title>Story</title></item></channel></rss>')).toBe('The Hacker News');
  expect(feedTitle('<feed><title>A, B</title><entry><title>E</title></entry></feed>')).toBe('A B');
  expect(feedTitle('<rss><channel><item><title>Story</title></item></channel></rss>')).toBeNull();
});
