import { keepKnownCitations } from '../shared/brief.ts';
import { rankOf } from '../shared/rank.ts';
import { errorMessage, isRecord } from '../shared/util.ts';
import type { Scale } from '../shared/types.ts';
import { escapeRegExp } from './watch.ts';

// Workers AI helpers. Articles are summarized in small batches (one AI call per
// batch) to stay well inside the free tier's daily neuron and subrequest limits.

export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'info';
const SEVERITIES: readonly Severity[] = ['critical', 'high', 'medium', 'low', 'info'];

/** What the AI needs to know about a Topic. */
export interface TopicBrief {
  name: string;
  focus: string;
  scale: Scale;
}

export const SECURITY_TOPIC: TopicBrief = {
  name: 'Security',
  scale: 'severity',
  focus: 'Vulnerabilities, attacks and breaches that affect a small website owner.',
};

const LABELS: Record<Scale, readonly string[]> = {
  severity: SEVERITIES,
  importance: ['must-read', 'good-to-know', 'skip'],
};
const NEUTRAL_LABEL: Record<Scale, string> = { severity: 'info', importance: 'good-to-know' };

/** What the AI helpers need from the Worker's environment. */
export type AiEnv = Pick<Env, 'AI' | 'AI_MODEL'>;

export interface Summary {
  summary: string;
  /** The Topic's label: a Severity for Security, must-read / good-to-know / skip otherwise. */
  severity: string;
  tags: string;
}

/** An Article waiting for a Summary. */
export interface PendingArticle {
  title: string;
  raw: string | null;
}

/** A summarized Article, as the Brief is written from it. */
export interface BriefArticle {
  id: number;
  title: string;
  source: string;
  summary: string;
  severity: string;
  watch_hit: string | null;
}

async function chat(env: AiEnv, system: string, user: string, maxTokens: number): Promise<string> {
  const out: unknown = await env.AI.run(env.AI_MODEL, {
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    max_tokens: maxTokens,
    temperature: 0.2,
  });
  const r = isRecord(out) && 'response' in out ? out.response : out;
  return typeof r === 'string' ? r : JSON.stringify(r);
}

export function extractJsonArray(text: string): unknown[] | null {
  const start = text.indexOf('[');
  const end = text.lastIndexOf(']');
  if (start >= 0 && end > start) {
    try {
      const parsed: unknown = JSON.parse(text.slice(start, end + 1));
      return Array.isArray(parsed) ? parsed : null;
    } catch { /* fall through to salvaging */ }
  }
  // Salvage: parse each {...} object on its own (handles a cut-off or broken entry).
  const objs: unknown[] = [];
  for (const m of text.match(/\{[^{}]*\}/g) || []) {
    try { objs.push(JSON.parse(m)); } catch { /* skip a broken entry */ }
  }
  return objs.length ? objs : null;
}

// Small models like to copy the input labels; strip them for a clean brief.
// A trailing "(#id)" citation is kept on purpose: the app turns it into a link.
const LEGACY_SOURCES = ['The Hacker News', 'BleepingComputer', 'Krebs on Security', 'SecurityWeek',
  'Dark Reading', 'The Record', 'Cloudflare Blog', 'CISA KEV'];

export function cleanDigest(text: string, sources: readonly string[] = LEGACY_SOURCES): string {
  const copied = sources.length ? new RegExp(`\\s\\((?:${sources.map(escapeRegExp).join('|')})\\)(:?)`) : null;
  return text.split('\n').map((l) => {
    const cleaned = l
      .replace(/^(\s*[-*•]\s*)#\d+\s+/, '$1')
      .replace(/^(\s*[-*•]\s*)((\[[^\]]*\]|\*\*)\s*)+/, '$1');
    return copied ? cleaned.replace(copied, '$1') : cleaned;
  }).join('\n').trim();
}

function fallback(item: PendingArticle, topic: TopicBrief): Summary {
  const first = (item.raw || item.title).split(/(?<=[.!?])\s/)[0] ?? '';
  return { summary: first.slice(0, 280), severity: NEUTRAL_LABEL[topic.scale], tags: '' };
}

function summaryPrompt(topic: TopicBrief): string {
  if (topic.scale === 'severity') {
    return 'You are a security analyst writing for a website owner. For each article, write a ' +
      '1-2 sentence plain-English summary that says what happened and who/what is affected, ' +
      'and if relevant what to do (patch, update, rotate keys). Rate severity for a typical ' +
      'website owner: critical (actively exploited, widely used software), high, medium, low, ' +
      'or info (news, policy, arrests, opinion). Give up to 3 short lowercase tags ' +
      '(e.g. "wordpress", "ransomware", "cve", "phishing", "data-breach"). ' +
      'Reply ONLY with a JSON array, one object per article in the same order: ' +
      '[{"i":0,"summary":"...","severity":"high","tags":["a","b"]}]';
  }
  return `You are a news analyst writing for one busy person. Topic: ${topic.name}. ` +
    `What matters to them: ${topic.focus} ` +
    'For each article, write a 1-2 sentence plain-English summary that says what happened and why it ' +
    'matters to them. Rate it in the "severity" field as must-read (changes their work or needs action), ' +
    'good-to-know, or skip (funding news, hype, opinion, off-topic). Give up to 3 short lowercase tags. ' +
    'Reply ONLY with a JSON array, one object per article in the same order: ' +
    '[{"i":0,"summary":"...","severity":"good-to-know","tags":["a","b"]}]';
}

/** One Summary per Article, in the same order. */
export async function summarizeBatch(
  env: AiEnv, items: PendingArticle[], topic: TopicBrief = SECURITY_TOPIC,
): Promise<Summary[]> {
  const system = summaryPrompt(topic);
  const user = items
    .map((it, i) => `#${i}\nTITLE: ${it.title}\nTEXT: ${(it.raw || '').slice(0, 700)}`)
    .join('\n\n');

  // Up to 2 tries; keep whichever reply gave the most usable entries.
  let parsed: unknown[] | null = null;
  for (let attempt = 0; attempt < 2 && (parsed?.length ?? 0) < items.length; attempt++) {
    try {
      const got = extractJsonArray(await chat(env, system, user, 180 * items.length));
      if ((got?.length ?? 0) < items.length) console.log(`AI batch: parsed ${got?.length ?? 0}/${items.length}`);
      if ((got?.length ?? 0) > (parsed?.length ?? 0)) parsed = got;
    } catch (e) {
      console.log('AI batch failed:', errorMessage(e));
    }
  }

  return items.map((it, i): Summary => {
    const r = parsed ? (parsed.find((p) => isRecord(p) && p.i === i) ?? parsed[i]) : null;
    if (!isRecord(r) || typeof r.summary !== 'string' || !r.summary.trim()) return fallback(it, topic);
    const sev = String(r.severity || '').toLowerCase();
    const tags: unknown[] = Array.isArray(r.tags) ? r.tags : String(r.tags || '').split(',');
    return {
      summary: r.summary.trim().slice(0, 600),
      severity: LABELS[topic.scale].includes(sev) ? sev : NEUTRAL_LABEL[topic.scale],
      tags: tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean).slice(0, 3).join(','),
    };
  });
}

/** Writes the morning brief from already-summarized items (each needs an id). */
export async function writeDigest(
  env: AiEnv, items: BriefArticle[], watchKeywords: string, topic: TopicBrief = SECURITY_TOPIC,
): Promise<string> {
  const shown = items.slice(0, 45);
  const lines = shown.map((it) =>
    `- #${it.id} [${it.severity}]${it.watch_hit ? ` [WATCH: ${it.watch_hit}]` : ''} ${it.title} (${it.source}): ${it.summary}`);
  const system =
    `You write the "${topic.name}" part of a short morning brief for one person who reads it on a phone. ` +
    `What matters to them: ${topic.focus} Their watch list: ${watchKeywords || 'none'}. ` +
    'Format exactly:\n' +
    'ACT NOW: 0-4 bullet points of things they should do or check today (items marked WATCH or at the top level first). Write "Nothing urgent." if none.\n' +
    'WORTH KNOWING: 3-6 bullet points of the other important stories.\n' +
    'Each bullet one line, start with "- ", plain sentence. ' +
    'End every bullet with the id of the article it is about, written like (#12), exactly one id per bullet. ' +
    'Do NOT copy the [severity] or [WATCH] labels or the source name. ' +
    'No intro, no outro, no markdown headings other than those two labels.';
  try {
    const text = await chat(env, system, lines.join('\n'), 700);
    if (text && text.length > 40) {
      return keepKnownCitations(cleanDigest(text, [...new Set(items.map((i) => i.source))]), new Set(shown.map((it) => it.id)));
    }
  } catch (e) {
    console.log('AI digest failed:', errorMessage(e));
  }
  // Fallback: no AI, still useful. Every bullet cites its own article.
  const top = items.filter((i) => i.watch_hit || rankOf(i.severity) <= 1).slice(0, 4);
  return 'ACT NOW:\n' + (top.length ? top.map((i) => `- ${i.title} (#${i.id})`).join('\n') : 'Nothing urgent.') +
    '\nWORTH KNOWING:\n' + items.filter((i) => !top.includes(i)).slice(0, 6).map((i) => `- ${i.title} (#${i.id})`).join('\n');
}
