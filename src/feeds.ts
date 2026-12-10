import { isRecord } from '../shared/util.ts';

export interface Feed {
  name: string;
  url: string;
}

// News sources. RSS/Atom feeds are published *for* machines, so they are not
// blocked like normal article pages. Add or remove freely.
export const FEEDS: Feed[] = [
  { name: 'The Hacker News', url: 'https://feeds.feedburner.com/TheHackersNews' },
  { name: 'BleepingComputer', url: 'https://www.bleepingcomputer.com/feed/' },
  { name: 'Krebs on Security', url: 'https://krebsonsecurity.com/feed/' },
  { name: 'SecurityWeek', url: 'https://www.securityweek.com/feed/' },
  { name: 'Dark Reading', url: 'https://www.darkreading.com/rss.xml' },
  { name: 'The Record', url: 'https://therecord.media/feed' },
  { name: 'Cloudflare Blog', url: 'https://blog.cloudflare.com/rss/' },
];

// CISA "Known Exploited Vulnerabilities" – a JSON list of CVEs being attacked
// right now. The most useful single source for "do I need to patch today?".
export const CISA_KEV_URL =
  'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json';

const UA = 'Mozilla/5.0 (compatible; instanews-reader/1.0; personal RSS reader)';

/** One Article as read from a feed, before it is stored. */
export interface FeedItem {
  title: string;
  url: string;
  source: string;
  published: string | null;
  raw: string;
}

export async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, application/json, */*' },
    cf: { cacheTtl: 600 },
  });
  if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
  return res.text();
}

// ---- tiny RSS / Atom parser (Workers have no DOMParser) --------------------

function decodeEntities(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#039;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

export function stripHtml(s: string | null | undefined): string {
  return decodeEntities(decodeEntities(s || ''))
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tag(block: string, name: string): string {
  const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i'));
  return m?.[1] !== undefined ? m[1].trim() : '';
}

function atomLink(block: string): string {
  const alt = block.match(/<link[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["']/i)
    || block.match(/<link[^>]*href=["']([^"']+)["'][^>]*rel=["']alternate["']/i)
    || block.match(/<link[^>]*href=["']([^"']+)["']/i);
  return alt?.[1] ?? '';
}

function toIso(d: string): string | null {
  const t = Date.parse(d);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

export function parseFeed(xml: string, source: string): FeedItem[] {
  const items: FeedItem[] = [];
  const isAtom = /<feed[\s>]/i.test(xml) && !/<rss[\s>]/i.test(xml);
  const re = isAtom ? /<entry[\s>][\s\S]*?<\/entry>/gi : /<item[\s>][\s\S]*?<\/item>/gi;
  for (const block of xml.match(re) || []) {
    const title = stripHtml(tag(block, 'title'));
    let url = isAtom ? atomLink(block) : decodeEntities(tag(block, 'link'));
    if (!url) url = decodeEntities(tag(block, 'guid'));
    url = url.trim();
    const body = isAtom
      ? tag(block, 'summary') || tag(block, 'content')
      : tag(block, 'description') || tag(block, 'content:encoded');
    const date = isAtom
      ? tag(block, 'updated') || tag(block, 'published')
      : tag(block, 'pubDate') || tag(block, 'dc:date');
    if (!title || !/^https?:\/\//.test(url)) continue;
    items.push({ title, url, source, published: toIso(date), raw: stripHtml(body).slice(0, 1500) });
  }
  return items;
}

// Read only the first `maxBytes` of a response (KEV is ~2 MB, newest first).
export async function fetchHead(url: string, maxBytes: number): Promise<string> {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
  if (!res.body) throw new Error(`${url} -> empty body`);
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let text = '';
  while (text.length < maxBytes) {
    const { done, value } = await reader.read();
    if (done) break;
    text += dec.decode(value, { stream: true });
  }
  reader.cancel().catch(() => { /* already closing */ });
  return text;
}

// Parses (possibly truncated) KEV JSON without JSON.parse on the whole file.
export function parseKev(text: string, sinceIso: string): FeedItem[] {
  const since = sinceIso.slice(0, 10);
  const out: FeedItem[] = [];
  for (const obj of text.match(/\{[^{}]*"cveID"[^{}]*\}/g) || []) {
    let v: unknown;
    try { v = JSON.parse(obj); } catch { continue; }
    if (!isRecord(v)) continue;
    const added = v.dateAdded;
    if (typeof added !== 'string' || !added || added < since) continue;
    out.push({
      title: `[KEV] ${v.cveID} – ${v.vendorProject} ${v.product}: ${v.vulnerabilityName}`,
      url: `https://nvd.nist.gov/vuln/detail/${v.cveID}`,
      source: 'CISA KEV',
      published: new Date(added + 'T00:00:00Z').toISOString(),
      raw: `${v.shortDescription} Required action: ${v.requiredAction} Due: ${v.dueDate}.` +
        (v.knownRansomwareCampaignUse === 'Known' ? ' Used in ransomware campaigns.' : ''),
    });
  }
  return out;
}
