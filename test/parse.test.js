import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFeed, parseKev, stripHtml } from '../src/feeds.js';
import { matchWatch } from '../src/index.js';

test('parses RSS items', () => {
  const xml = `<rss><channel><item><title><![CDATA[Big &amp; bad bug]]></title>
    <link>https://ex.com/a</link><pubDate>Mon, 07 Dec 2026 10:00:00 GMT</pubDate>
    <description>&lt;p&gt;Patch &lt;b&gt;now&lt;/b&gt;&lt;/p&gt;</description></item></channel></rss>`;
  const [it] = parseFeed(xml, 'X');
  assert.equal(it.title, 'Big & bad bug');
  assert.equal(it.url, 'https://ex.com/a');
  assert.equal(it.raw, 'Patch now');
  assert.equal(it.published, '2026-12-07T10:00:00.000Z');
});

test('parses Atom entries', () => {
  const xml = `<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Hi</title>
    <link rel="alternate" href="https://ex.com/b"/><updated>2026-12-06T00:00:00Z</updated>
    <summary>Sum</summary></entry></feed>`;
  const [it] = parseFeed(xml, 'Y');
  assert.equal(it.url, 'https://ex.com/b');
  assert.equal(it.raw, 'Sum');
});

test('parses truncated KEV json', () => {
  const text = `{"title":"x","vulnerabilities":[{"cveID":"CVE-2026-1","vendorProject":"Acme","product":"Web",
    "vulnerabilityName":"RCE","dateAdded":"2026-12-05","shortDescription":"Bad.","requiredAction":"Patch.",
    "dueDate":"2026-12-26","knownRansomwareCampaignUse":"Known","notes":"","cwes":["CWE-78"]},
    {"cveID":"CVE-2020-2","vendorProject":"Old","product":"Thing","vulnerabilityName":"Old","dateAdded":"2020-01-01",
    "shortDescription":"","requiredAction":"","dueDate":"","knownRansomwareCampaignUse":"Unknown","notes":"","cwes":[]},{"cveID":"CVE-tru`;
  const out = parseKev(text, '2026-12-04T00:00:00Z');
  assert.equal(out.length, 1);
  assert.match(out[0].title, /CVE-2026-1/);
  assert.match(out[0].raw, /ransomware/);
});

test('watch keywords match whole words only', () => {
  const kw = ['php', 'node.js', 'npm'];
  assert.equal(matchWatch(kw, 'New PHP 8 flaw'), 'php');
  assert.equal(matchWatch(kw, 'phishing wave'), null);
  assert.equal(matchWatch(kw, 'Node.js and npm worm'), 'node.js,npm');
});

test('stripHtml handles double-encoded entities', () => {
  assert.equal(stripHtml('&amp;lt;b&amp;gt;x&amp;lt;/b&amp;gt; &#8217;'), 'x ’');
});

import { extractJsonArray, cleanDigest } from '../src/ai.js';

test('salvages objects from broken AI JSON', () => {
  const txt = '[\n {"i":0,"summary":"a","tags":["x"]},\n {"i":1,"summary":"b "bad" quote"},\n {"i":2,"summary":"c"}';
  assert.deepEqual(extractJsonArray(txt).map((o) => o.i), [0, 2]);
});

test('cleans copied labels from the brief', () => {
  const t = '- [critical] [WATCH: apache] Apache flaw (The Hacker News): patch now.';
  assert.equal(cleanDigest(t), '- Apache flaw: patch now.');
});
