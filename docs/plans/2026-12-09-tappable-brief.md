# Tappable Brief Lines Implementation Plan

> **For agentic workers:** Implement this plan task-by-task, in order — one fresh subagent per task (recommended) or inline in one session. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every bullet in the Brief links to the Article it is about, in the app, in Telegram and when shared.

**Architecture:** The AI ends each bullet with a citation `(#<article id>)`. A small pure module, `public/brief.js`, parses, validates and converts citations; it is imported by both the Worker (`src/`) and the PWA (`public/app.js`), so there is one definition of the marker. Unknown ids are removed before the Brief is stored.

**Tech Stack:** Cloudflare Worker (plain JS ES modules), D1, Workers AI, plain-JS PWA, `node --test`.

Spec: `docs/specs/2026-12-09-tappable-brief-design.md`

**Order:** do this plan before `docs/plans/2026-12-09-configurable-watch-list.md`. Task 3 here creates the test helper `test/helpers/env.js` that plan uses.

## Global Constraints

- Free plan only: 10 ms CPU per Worker run, 10,000 Workers AI neurons per day. Keep each run small (ADR 0002, ADR 0003).
- Never fetch article pages; read feeds only (ADR 0001).
- No build tooling for the PWA; keep it dependency-free.
- One link per bullet; no multi-source bullets (spec assumption).
- A bullet with no valid citation renders as plain text. Briefs stored before this change must still render.
- Tapping a bullet opens the original Article page in a new tab (`target="_blank" rel="noopener"`).
- Brief and Article are the glossary terms; do not introduce "digest"/"item" in new user-facing text.

## File Structure

- Create `public/brief.js` — pure citation + Brief-parsing helpers, shared by Worker and PWA. No DOM, no Worker APIs.
- Create `test/brief.test.js` — unit tests for `public/brief.js`.
- Create `test/brief-ai.test.js` — tests for the Brief writer in `src/ai.js`.
- Create `test/helpers/env.js` — fake Worker env backed by real SQLite (`node:sqlite`, the engine D1 uses).
- Create `test/brief-pipeline.test.js` — runs the Brief step end to end against the fake env.
- Modify `src/ai.js` — `cleanDigest`, `writeDigest`.
- Modify `src/index.js` — `buildDigest` returns Article urls; `telegramText`.
- Modify `public/app.js`, `public/style.css`, `public/sw.js` — render links, share with URLs, cache the new file.
- Modify `package.json` — test script flag, Node engine.

---

### Task 1: Citation helpers and Brief parser (`public/brief.js`)

**Files:**
- Create: `public/brief.js`
- Test: `test/brief.test.js`

**Interfaces:**
- Consumes: nothing.
- Produces (all exported from `public/brief.js`):
  - `splitCitation(line: string): { text: string, id: number | null }` — `text` has every citation removed; `id` is the first citation's id.
  - `keepKnownCitations(body: string, known: Set<number>): string` — per line, removes all citations and re-appends one ` (#id)` for the first known id; a line with no known id ends up with none.
  - `citationsToUrls(body: string, urlById: Map<number, string>): string` — replaces each citation with ` <url>`, or removes it when the id is not in the map.
  - `parseBrief(body: string): Array<{ title: string, lines: Array<{ text: string, id: number | null }> }>`

- [ ] **Step 1: Write the failing tests**

Create `test/brief.test.js`:

```js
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
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --test test/brief.test.js`
Expected: FAIL with `Cannot find module '.../public/brief.js'` (ERR_MODULE_NOT_FOUND).

- [ ] **Step 3: Write the implementation**

Create `public/brief.js`:

```js
// Pure helpers for the Brief's citations, e.g. "Patch Apache now (#12)" where 12 is an Article id.
// Imported by the Worker (src/) and by the PWA (public/app.js): no DOM, no Worker APIs.

// A citation plus the space before it. Tolerates extras the model may add, e.g. "(#3, #4)".
const MARK = /\s*\(#(\d+)[^)]*\)/g;

/** One bullet -> its text without any citation, and the id of the first citation (or null). */
export function splitCitation(line) {
  const first = /\(#(\d+)[^)]*\)/.exec(line);
  return { text: line.replace(MARK, '').trim(), id: first ? Number(first[1]) : null };
}

/** Keeps at most one citation per line, only if its id is in `known`; it is moved to the line's end. */
export function keepKnownCitations(body, known) {
  return body.split('\n').map((line) => {
    const ids = [];
    const stripped = line.replace(MARK, (_, n) => { ids.push(Number(n)); return ''; }).trimEnd();
    const id = ids.find((n) => known.has(n));
    return id === undefined ? stripped : `${stripped} (#${id})`;
  }).join('\n');
}

/** Replaces each citation with the Article's url (for Telegram and Share); unknown ids are removed. */
export function citationsToUrls(body, urlById) {
  return body.replace(MARK, (_, n) => {
    const url = urlById.get(Number(n));
    return url ? ` ${url}` : '';
  });
}

/** Brief text -> sections of lines: [{ title, lines: [{ text, id }] }]. */
export function parseBrief(body) {
  const sections = [];
  let cur = null;
  for (let line of body.replace(/\*\*/g, '').split('\n')) {
    line = line.trim();
    if (!line) continue;
    const head = line.match(/^#*\s*(ACT NOW|WORTH KNOWING)\s*:?\s*(.*)$/i);
    if (head) {
      cur = { title: head[1].toUpperCase(), lines: [] };
      sections.push(cur);
      if (head[2]) cur.lines.push(splitCitation(head[2]));
      continue;
    }
    if (!cur) { cur = { title: 'BRIEF', lines: [] }; sections.push(cur); }
    cur.lines.push(splitCitation(line.replace(/^[-*•]\s*/, '').replace(/^(\[[^\]]*\]\s*)+/, '')));
  }
  return sections;
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `node --test test/brief.test.js`
Expected: PASS, 6 tests.

- [ ] **Step 5: Commit**

```bash
git add public/brief.js test/brief.test.js
git commit -m "Add Brief citation helpers" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 2: The Brief writer cites Article ids (`src/ai.js`)

**Files:**
- Modify: `src/ai.js` (`cleanDigest` at lines 33-39, `writeDigest` at lines 81-108; add one import at the top)
- Test: `test/brief-ai.test.js`

**Interfaces:**
- Consumes: `keepKnownCitations(body, known)` from `public/brief.js` (Task 1).
- Produces: `writeDigest(env, items, watchKeywords)` where each item now needs `id` (number) as well as `title, source, summary, severity, watch_hit`. The returned Brief text has at most one `(#id)` per bullet, only for ids present in `items.slice(0, 45)`. `cleanDigest(text)` also strips a leading `#<n>` after the bullet marker.

- [ ] **Step 1: Write the failing tests**

Create `test/brief-ai.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanDigest, writeDigest } from '../src/ai.js';

const items = [
  { id: 1, title: 'Apache flaw', source: 'S', summary: 'Patch it.', severity: 'critical', watch_hit: 'apache' },
  { id: 2, title: 'Other', source: 'S', summary: 'Meh.', severity: 'low', watch_hit: null },
];
const envReplying = (response, seen) => ({
  AI_MODEL: 'test-model',
  AI: { run: async (_model, req) => { seen?.push(req); return { response }; } },
});

test('cleanDigest strips a copied leading #id but keeps the trailing citation', () => {
  const t = '- #12 [high] Apache flaw (The Hacker News): patch now. (#12)';
  assert.equal(cleanDigest(t), '- Apache flaw: patch now. (#12)');
});

test('writeDigest gives the AI each article id and keeps only known citations', async () => {
  const seen = [];
  const reply = 'ACT NOW:\n- Patch Apache today (#1)\nWORTH KNOWING:\n- Something invented (#99)\n- Other story (#2)';
  const body = await writeDigest(envReplying(reply, seen), items, 'apache');
  assert.equal(body,
    'ACT NOW:\n- Patch Apache today (#1)\nWORTH KNOWING:\n- Something invented\n- Other story (#2)');
  assert.ok(seen[0].messages[1].content.startsWith('- #1 [critical] [WATCH: apache] Apache flaw (S): Patch it.'));
  assert.match(seen[0].messages[0].content, /\(#12\)/);
});

test('the titles-only fallback cites the right ids', async () => {
  const env = { AI_MODEL: 'm', AI: { run: async () => { throw new Error('down'); } } };
  const body = await writeDigest(env, items, 'apache');
  assert.equal(body, 'ACT NOW:\n- Apache flaw (#1)\nWORTH KNOWING:\n- Other (#2)');
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --test test/brief-ai.test.js`
Expected: FAIL — the first test gets `- #12 Apache flaw: patch now. (#12)` style output (no leading-`#` stripping), the second and third assertions fail because lines have no `#id`.

- [ ] **Step 3: Write the implementation**

In `src/ai.js`, add this import as the first line after the header comment (before `const SEVERITIES`):

```js
import { keepKnownCitations } from '../public/brief.js';
```

Replace `cleanDigest` with:

```js
// Small models like to copy the input labels; strip them for a clean brief.
// A trailing "(#id)" citation is kept on purpose: the app turns it into a link.
export function cleanDigest(text) {
  return text.split('\n').map((l) => l
    .replace(/^(\s*[-*•]\s*)#\d+\s+/, '$1')
    .replace(/^(\s*[-*•]\s*)((\[[^\]]*\]|\*\*)\s*)+/, '$1')
    .replace(/\s\((The Hacker News|BleepingComputer|Krebs on Security|SecurityWeek|Dark Reading|The Record|Cloudflare Blog|CISA KEV)\)(:?)/, '$2'))
    .join('\n').trim();
}
```

Replace `writeDigest` with:

```js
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
```

- [ ] **Step 4: Run the whole test suite**

Run: `npm test`
Expected: PASS — the 7 existing tests (including `cleans copied labels from the brief`) and the new ones. The AI-failure test prints one `AI digest failed: down` log line; that is expected.

- [ ] **Step 5: Commit**

```bash
git add src/ai.js test/brief-ai.test.js
git commit -m "Brief writer cites Article ids and drops invented ones" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 3: The Brief pipeline returns Article urls; Telegram sends links

**Files:**
- Create: `test/helpers/env.js`
- Create: `test/brief-pipeline.test.js`
- Modify: `src/index.js` (import at line 1-2; `buildDigest` lines 76-96; `notifyTelegram` lines 98-108)
- Modify: `package.json` (`scripts.test`, new `engines`)

**Interfaces:**
- Consumes: `citationsToUrls` (Task 1); `writeDigest` with ids (Task 2).
- Produces:
  - `makeEnv(overrides?: object): env` from `test/helpers/env.js` — `env.DB` is a D1-shaped wrapper (`prepare(sql).bind(...).first()/all()/run()`, `batch(stmts)`) over a fresh in-memory SQLite database that has `schema.sql` applied; `env.AI.run` returns `{ response: '' }` unless overridden; defaults `AI_MODEL: 'test-model'`, `TZ_OFFSET_HOURS: '0'`, `WATCH_KEYWORDS: ''`, `ADMIN_TOKEN: 'secret'`. Also exposes `env.DB.sqlite` (the raw `DatabaseSync`) for seeding. The watch-list plan reuses this helper.
  - `DIGEST_STEP` is exported from `src/sources.js` (the step number that writes the Brief). Never export a non-function from `src/index.js`.
  - `runStep(env, DIGEST_STEP).digestObj` is `{ day, body, count, urls: Map<number, string> }`.
  - `export function telegramText(digest, appUrl): string`.

- [ ] **Step 1: Write the test helper**

Create `test/helpers/env.js`:

```js
// A fake Worker env for tests. D1 is SQLite underneath, so the real schema.sql runs on node:sqlite.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

const schema = readFileSync(new URL('../../schema.sql', import.meta.url), 'utf8');

class Statement {
  constructor(sqlite, sql, params = []) { this.sqlite = sqlite; this.sql = sql; this.params = params; }
  bind(...params) { return new Statement(this.sqlite, this.sql, params); }
  async first() {
    const row = this.sqlite.prepare(this.sql).get(...this.params);
    return row ? { ...row } : null;
  }
  async all() {
    return { results: this.sqlite.prepare(this.sql).all(...this.params).map((r) => ({ ...r })) };
  }
  async run() {
    this.sqlite.prepare(this.sql).run(...this.params);
    return { success: true };
  }
}

export function makeDb() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(schema);
  return {
    sqlite,
    prepare: (sql) => new Statement(sqlite, sql),
    // Like D1's batch: all statements or none.
    async batch(statements) {
      const out = [];
      sqlite.exec('BEGIN');
      try {
        for (const s of statements) out.push(await s.run());
        sqlite.exec('COMMIT');
      } catch (e) {
        sqlite.exec('ROLLBACK');
        throw e;
      }
      return out;
    },
  };
}

export function makeEnv(overrides = {}) {
  return {
    DB: makeDb(),
    AI: { run: async () => ({ response: '' }) },
    AI_MODEL: 'test-model',
    TZ_OFFSET_HOURS: '0',
    WATCH_KEYWORDS: '',
    ADMIN_TOKEN: 'secret',
    ...overrides,
  };
}
```

- [ ] **Step 2: Write the failing test**

Create `test/brief-pipeline.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runStep, telegramText } from '../src/index.js';
import { DIGEST_STEP } from '../src/sources.js';
import { makeEnv } from './helpers/env.js';

async function seedArticle(env, id, url, title, severity) {
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO items (id, url, title, source, published, fetched_at, summary, severity)
     VALUES (?, ?, ?, 'S', ?, ?, 'Summary.', ?)`).bind(id, url, title, now, now, severity).run();
}

test('the Brief step stores only known citations and returns the Article urls', async () => {
  const reply = 'ACT NOW:\n- Patch Apache (#1)\nWORTH KNOWING:\n- Invented story (#99)\n- Other (#2)';
  const env = makeEnv({ AI: { run: async () => ({ response: reply }) } });
  await seedArticle(env, 1, 'https://ex.com/a', 'Apache flaw', 'critical');
  await seedArticle(env, 2, 'https://ex.com/b', 'Other', 'low');

  const { digestObj } = await runStep(env, DIGEST_STEP);

  assert.equal(digestObj.body,
    'ACT NOW:\n- Patch Apache (#1)\nWORTH KNOWING:\n- Invented story\n- Other (#2)');
  assert.equal(digestObj.urls.get(1), 'https://ex.com/a');
  assert.equal(digestObj.urls.get(2), 'https://ex.com/b');
  const stored = await env.DB.prepare('SELECT body FROM digests WHERE day = ?').bind(digestObj.day).first();
  assert.equal(stored.body, digestObj.body);

  const text = telegramText(digestObj, 'https://app.example');
  assert.match(text, /- Patch Apache https:\/\/ex\.com\/a/);
  assert.doesNotMatch(text, /\(#\d+\)/);
  assert.match(text, /https:\/\/app\.example$/);
});
```

- [ ] **Step 3: Run the test to verify it fails**

Run: `node --test test/brief-pipeline.test.js`
Expected: FAIL — `telegramText` is not exported from `src/index.js` (SyntaxError: does not provide an export named).

- [ ] **Step 4: Write the implementation**

In `src/index.js`:

a) Add to the imports (after line 2):

```js
import { citationsToUrls } from '../public/brief.js';
```

b) `DIGEST_STEP` already lives in `src/sources.js` (ticket 01); do not export constants from `src/index.js`: Cloudflare refuses non-function named exports from the Worker's main file and the Worker will not start.

c) In `buildDigest`, change the SELECT to include `id` and `url`, and return the url map. Replace the query and the final return:

```js
  const { results } = await env.DB.prepare(
    `SELECT id, url, title, source, summary, severity, watch_hit FROM items
     WHERE summary IS NOT NULL AND COALESCE(published, fetched_at) >= ?`).bind(since).all();
```

```js
  return { day, body, count: results.length, urls: new Map(results.map((r) => [r.id, r.url])) };
```

d) Replace `notifyTelegram` with:

```js
export function telegramText(digest, appUrl) {
  return (`🛡 Morning security brief – ${digest.day} (${digest.count} stories)\n\n` +
    citationsToUrls(digest.body, digest.urls) + (appUrl ? `\n\n${appUrl}` : '')).slice(0, 4000);
}

async function notifyTelegram(env, digest) {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return;
  const text = telegramText(digest, env.APP_URL);
  const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text, disable_web_page_preview: true }),
  });
  if (!res.ok) console.log('Telegram failed:', res.status, await res.text());
}
```

e) The empty-day Brief literal (`'ACT NOW:\nNothing urgent.\nWORTH KNOWING:\n- No new stories in the last 24 hours.'`) needs no change.

In `package.json`, set the test script and add the Node floor (`node:sqlite` is used by the tests):

```json
    "test": "node --disable-warning=ExperimentalWarning --test test/*.test.js"
```

and add at the top level, next to `"type": "module"`:

```json
  "engines": { "node": ">=22.13" },
```

- [ ] **Step 5: Run the whole test suite**

Run: `npm test`
Expected: PASS — all earlier tests plus `the Brief step stores only known citations…`, with no SQLite warning printed.

- [ ] **Step 6: Commit**

```bash
git add src/index.js package.json test/helpers/env.js test/brief-pipeline.test.js
git commit -m "Brief step returns Article urls; Telegram sends links instead of ids" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 4: The app renders links, shares URLs, and caches the new file

**Files:**
- Modify: `public/app.js` (add import at line 1; remove `parseBrief` lines 49-65; rewrite `renderBrief` lines 67-86)
- Modify: `public/style.css` (append)
- Modify: `public/sw.js` (lines 2-3)

**Interfaces:**
- Consumes: `parseBrief`, `citationsToUrls` from `/brief.js` (Task 1). `state.items` entries have `{ id, url, source, severity }` (already returned by `/api/items`).
- Produces: nothing for later tasks.

- [ ] **Step 1: Edit `public/app.js`**

Add as the very first line of the file:

```js
import { parseBrief, citationsToUrls } from '/brief.js';
```

Delete the whole `function parseBrief(body) { … }` (the block under `// ---- Brief ----`; keep the comment header).

Replace `renderBrief` with:

```js
function renderBrief() {
  const el = $('#brief');
  const d = state.digest;
  if (!d) {
    el.innerHTML = `<div class="empty">No brief yet.<br>The first one arrives tomorrow morning, or fetch now.
      <br><button class="btn" id="first-run">Fetch news now</button></div>`;
    $('#first-run').onclick = runAll;
    return;
  }
  const byId = new Map(state.items.map((it) => [it.id, it]));
  const bullet = (l) => {
    const it = l.id === null ? null : byId.get(l.id);
    if (!it) return `<li>${esc(l.text)}</li>`;
    const sev = it.severity ? `<span class="chip sev-${esc(it.severity)}">${esc(it.severity)}</span> ` : '';
    return `<li><a class="cite-link" href="${esc(it.url)}" target="_blank" rel="noopener">${esc(l.text)}</a>
      <span class="cite">${sev}${esc(it.source)}</span></li>`;
  };
  const sections = parseBrief(d.body);
  el.innerHTML = `<p class="meta">${esc(d.day)} · ${d.item_count} stories · updated ${esc(ago(d.created_at))}
      <button class="share" id="share-brief">Share</button></p>` +
    sections.map((s) => {
      const calm = s.title === 'ACT NOW' && s.lines.length === 1 && /nothing urgent/i.test(s.lines[0].text);
      const cls = s.title === 'ACT NOW' ? (calm ? 'act calm' : 'act') : 'know';
      const body = calm ? `<p style="margin:0">Nothing urgent today.</p>`
        : `<ul>${s.lines.map(bullet).join('')}</ul>`;
      return `<div class="card brief ${cls}"><h2>${esc(s.title)}</h2>${body}</div>`;
    }).join('');
  $('#share-brief').onclick = () => share(
    `Security brief ${d.day}`,
    citationsToUrls(d.body, new Map(state.items.map((it) => [it.id, it.url]))),
    location.origin);
}
```

- [ ] **Step 2: Append to `public/style.css`**

```css
.cite-link { color: var(--text); text-decoration: none; overflow-wrap: anywhere; }
.cite-link:active { opacity: .6; }
.cite { display: block; margin-top: 2px; font-size: 12px; color: var(--muted); }
```

- [ ] **Step 3: Update `public/sw.js`**

Change lines 2-3 so existing installs fetch the new module and drop the old cache:

```js
const CACHE = 'instanews-v2';
const SHELL = ['/', '/index.html', '/style.css', '/app.js', '/brief.js', '/icon.svg', '/manifest.webmanifest'];
```

- [ ] **Step 4: Seed a local database to look at**

Run (from the repo root; creates local D1 state only, nothing remote):

```bash
npm run db:init:local
```

```bash
npx wrangler d1 execute instanews --local --command "INSERT OR REPLACE INTO items (id, url, title, source, published, fetched_at, summary, severity) VALUES (9001, 'https://example.com/apache', 'Apache flaw', 'The Hacker News', strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now'), 'Patch it.', 'critical')"
```

```bash
npx wrangler d1 execute instanews --local --command "INSERT OR REPLACE INTO digests (day, body, item_count, created_at) VALUES (date('now','+7 hours'), 'ACT NOW:'||char(10)||'- Patch Apache today (#9001)'||char(10)||'- A line with no citation'||char(10)||'WORTH KNOWING:'||char(10)||'- Cites a missing article (#424242)', 1, datetime('now'))"
```

Expected: each prints a success result with `changes: 1` (or similar).

- [ ] **Step 5: Look at it in the browser**

Run: `npm run dev` (serves on http://localhost:8787; Workers AI calls are not made by reading the Brief).
Open `http://localhost:8787` in the browser and check:
  - "Patch Apache today" is a link showing a `CRITICAL` chip and `The Hacker News`; clicking it opens `https://example.com/apache` in a new tab.
  - "A line with no citation" and "Cites a missing article" render as plain text with no link and no `(#…)` text.
  - Tap **Share** on the Brief: on desktop the clipboard text contains `- Patch Apache today https://example.com/apache`, the uncited lines carry no `(#…)`, and the text ends with the origin URL.
  - Browser console has no errors; the "All news" tab still lists the Apache Article.
Stop the dev server afterwards.

- [ ] **Step 6: Run the tests and commit**

Run: `npm test`
Expected: PASS (nothing here touches tested code, but the module import must stay valid).

```bash
git add public/app.js public/style.css public/sw.js
git commit -m "Brief bullets link to their source Article" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

## Self-review (against the spec)

- Writing the Brief — ids in input, prompt rule, `cleanDigest` keeps markers, unknown ids removed, fallback cites: Task 2.
- Storage/API unchanged; ids resolved against loaded items; old Briefs unchanged: Task 4 (`byId` miss → plain text); no schema change anywhere.
- Telegram swaps markers for URLs, drops unresolved: Task 1 (`citationsToUrls`) + Task 3 (`telegramText`, `urls` Map).
- PWA link + Source + Severity chip, plain text when unresolved, Share with URLs: Task 4.
- Testing list (clean keeps/drops ids; fallback ids; marker→URL for Telegram and Share; manual browser pass with linked, unlinked, old Brief): Tasks 1-4. The "old Brief without markers" case is the seeded line with no citation plus the missing-article line.
- Names used consistently: `splitCitation`, `keepKnownCitations`, `citationsToUrls`, `parseBrief`, `telegramText`, `DIGEST_STEP`, `makeEnv`.
