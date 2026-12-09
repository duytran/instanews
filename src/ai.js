import { keepKnownCitations } from '../public/brief.js';

// Workers AI helpers. Articles are summarized in small batches (one AI call per
// batch) to stay well inside the free tier's daily neuron and subrequest limits.

const SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'];

async function chat(env, system, user, maxTokens) {
  const out = await env.AI.run(env.AI_MODEL, {
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    max_tokens: maxTokens,
    temperature: 0.2,
  });
  const r = out?.response ?? out;
  return typeof r === 'string' ? r : JSON.stringify(r);
}

export function extractJsonArray(text) {
  const start = text.indexOf('[');
  const end = text.lastIndexOf(']');
  if (start >= 0 && end > start) {
    try { return JSON.parse(text.slice(start, end + 1)); } catch {}
  }
  // Salvage: parse each {...} object on its own (handles a cut-off or broken entry).
  const objs = [];
  for (const m of text.match(/\{[^{}]*\}/g) || []) {
    try { objs.push(JSON.parse(m)); } catch {}
  }
  return objs.length ? objs : null;
}

// Small models like to copy the input labels; strip them for a clean brief.
// A trailing "(#id)" citation is kept on purpose: the app turns it into a link.
export function cleanDigest(text) {
  return text.split('\n').map((l) => l
    .replace(/^(\s*[-*•]\s*)#\d+\s+/, '$1')
    .replace(/^(\s*[-*•]\s*)((\[[^\]]*\]|\*\*)\s*)+/, '$1')
    .replace(/\s\((The Hacker News|BleepingComputer|Krebs on Security|SecurityWeek|Dark Reading|The Record|Cloudflare Blog|CISA KEV)\)(:?)/, '$2'))
    .join('\n').trim();
}

function fallback(item) {
  const first = (item.raw || item.title).split(/(?<=[.!?])\s/)[0];
  return { summary: first.slice(0, 280), severity: 'info', tags: '' };
}

/** items: [{title, raw}] -> [{summary, severity, tags}] (same order). */
export async function summarizeBatch(env, items) {
  const system =
    'You are a security analyst writing for a website owner. For each article, write a ' +
    '1-2 sentence plain-English summary that says what happened and who/what is affected, ' +
    'and if relevant what to do (patch, update, rotate keys). Rate severity for a typical ' +
    'website owner: critical (actively exploited, widely used software), high, medium, low, ' +
    'or info (news, policy, arrests, opinion). Give up to 3 short lowercase tags ' +
    '(e.g. "wordpress", "ransomware", "cve", "phishing", "data-breach"). ' +
    'Reply ONLY with a JSON array, one object per article in the same order: ' +
    '[{"i":0,"summary":"...","severity":"high","tags":["a","b"]}]';
  const user = items
    .map((it, i) => `#${i}\nTITLE: ${it.title}\nTEXT: ${(it.raw || '').slice(0, 700)}`)
    .join('\n\n');

  // Up to 2 tries; keep whichever reply gave the most usable entries.
  let parsed = null;
  for (let attempt = 0; attempt < 2 && (parsed?.length ?? 0) < items.length; attempt++) {
    try {
      const got = extractJsonArray(await chat(env, system, user, 180 * items.length));
      if ((got?.length ?? 0) < items.length) console.log(`AI batch: parsed ${got?.length ?? 0}/${items.length}`);
      if ((got?.length ?? 0) > (parsed?.length ?? 0)) parsed = got;
    } catch (e) {
      console.log('AI batch failed:', e.message);
    }
  }

  return items.map((it, i) => {
    const r = Array.isArray(parsed) ? parsed.find((p) => p && p.i === i) ?? parsed[i] : null;
    if (!r || typeof r.summary !== 'string' || !r.summary.trim()) return fallback(it);
    const sev = String(r.severity || '').toLowerCase();
    return {
      summary: r.summary.trim().slice(0, 600),
      severity: SEVERITIES.includes(sev) ? sev : 'info',
      tags: (Array.isArray(r.tags) ? r.tags : String(r.tags || '').split(','))
        .map((t) => String(t).trim().toLowerCase()).filter(Boolean).slice(0, 3).join(','),
    };
  });
}

/** Writes the morning brief from already-summarized items (each needs an id). */
export async function writeDigest(env, items, watchKeywords) {
  const shown = items.slice(0, 45);
  const lines = shown.map((it) =>
    `- #${it.id} [${it.severity}]${it.watch_hit ? ` [WATCH: ${it.watch_hit}]` : ''} ${it.title} (${it.source}): ${it.summary}`);
  const system =
    'You write a short morning security brief for a website owner who reads it on a phone. ' +
    `Their stack/watch list: ${watchKeywords || 'general web'}. ` +
    'Format exactly:\n' +
    'ACT NOW: 0-4 bullet points of things they should patch or check today (items marked WATCH or critical first). Write "Nothing urgent." if none.\n' +
    'WORTH KNOWING: 3-6 bullet points of the other important stories.\n' +
    'Each bullet one line, start with "- ", plain sentence. ' +
    'End every bullet with the id of the article it is about, written like (#12), exactly one id per bullet. ' +
    'Do NOT copy the [severity] or [WATCH] labels or the source name. ' +
    'No intro, no outro, no markdown headings other than those two labels.';
  try {
    const text = await chat(env, system, lines.join('\n'), 700);
    if (text && text.length > 40) {
      return keepKnownCitations(cleanDigest(text), new Set(shown.map((it) => it.id)));
    }
  } catch (e) {
    console.log('AI digest failed:', e.message);
  }
  // Fallback: no AI, still useful. Every bullet cites its own article.
  const top = items.filter((i) => i.watch_hit || ['critical', 'high'].includes(i.severity)).slice(0, 4);
  return 'ACT NOW:\n' + (top.length ? top.map((i) => `- ${i.title} (#${i.id})`).join('\n') : 'Nothing urgent.') +
    '\nWORTH KNOWING:\n' + items.filter((i) => !top.includes(i)).slice(0, 6).map((i) => `- ${i.title} (#${i.id})`).join('\n');
}
