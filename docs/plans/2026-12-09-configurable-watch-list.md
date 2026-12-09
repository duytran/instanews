# Configurable Watch List Implementation Plan

> **For agentic workers:** Implement this plan task-by-task, in order — one fresh subagent per task (recommended) or inline in one session. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The owner edits their Watch list (name + aliases per entry) inside the app; new Articles and Articles from the last 3 days are matched against it with no redeploy.

**Architecture:** A pure module `src/watch.js` validates entries and compiles them into a matcher. `src/watch-store.js` keeps the list in a new D1 table (seeded from `WATCH_KEYWORDS` while the table is empty) and re-matches recent Articles after a save. The Worker gets `GET`/`PUT /api/watch`; the PWA gets a "My stack" dialog.

**Tech Stack:** Cloudflare Worker (plain JS ES modules), D1, plain-JS PWA, `node --test` with `node:sqlite`.

Spec: `docs/specs/2026-12-09-configurable-watch-list-design.md`

**Prerequisite:** `docs/plans/2026-12-09-tappable-brief.md` is done first. It creates `test/helpers/env.js` (`makeEnv`, with a real-SQLite `env.DB`), adds `src/sources.js` exporting `SOURCES` and `DIGEST_STEP`, and sets the test script flag. If `test/helpers/env.js` does not exist, stop and do that plan first.

## Global Constraints

- Free plan only: 10 ms CPU per Worker run, 10,000 Workers AI neurons per day (ADR 0002, ADR 0003). Re-matching after a save must fit the CPU limit.
- Never fetch article pages; matching uses title and Excerpt only, as today (ADR 0001).
- No build tooling for the PWA; keep it dependency-free.
- Matching is whole-word and case-insensitive: `php` must not match `phishing`; `node.js` must not match `nodejs` unless `nodejs` is an alias.
- Limits: at most 30 entries, at most 10 aliases per entry, names and aliases 1–40 characters. At least 1 entry.
- `watch_hit` stores entry **names** (never aliases), comma-separated; so names cannot contain commas.
- Reading the list is public; saving needs the admin token (`Authorization: Bearer <ADMIN_TOKEN>`).
- One shared list for the single owner; no accounts.

## File Structure

- Create `src/watch.js` — pure: `compileWatch`, `matchWatch`, `entriesFromKeywords`, `validateEntries`.
- Create `src/watch-store.js` — D1 access: `loadWatch`, `saveWatch`, `rematchRecent`.
- Create `test/watch.test.js`, `test/watch-store.test.js`, `test/watch-pipeline.test.js`, `test/watch-api.test.js`.
- Modify `schema.sql` — `watch_entries` table.
- Modify `src/index.js` — use the stored list in `collect`, `buildDigest`, `/api/digest`; add `/api/watch`; remove the old `watchList`/`matchWatch`.
- Modify `test/parse.test.js` — drop the old keyword test (moved to `test/watch.test.js`).
- Modify `public/index.html`, `public/app.js`, `public/style.css`, `public/sw.js` — "My stack" dialog.
- Modify `README.md`, `GLOSSARY.md`.

---

### Task 1: Entry matching and validation (`src/watch.js`)

**Files:**
- Create: `src/watch.js`
- Test: `test/watch.test.js`

**Interfaces:**
- Consumes: nothing.
- Produces (exported from `src/watch.js`), where an *entry* is `{ name: string, aliases: string[] }` (stored entries also carry `id`):
  - `compileWatch(entries): (text: string) => string | null` — builds each entry's regex once; the returned function gives the matching entry names joined by `,` in entry order, or `null`.
  - `matchWatch(entries, text): string | null` — `compileWatch(entries)(text)`.
  - `entriesFromKeywords(csv: string): Array<{ id: null, name, aliases: [name] }>` — splits on commas, trims, drops empties and duplicates (case-insensitive), caps at 30.
  - `validateEntries(input: unknown): { ok: true, entries } | { ok: false, error: string }`. Accepts `aliases` as an array or a comma-separated string. An entry with no aliases gets `[name]`. Exact error strings: `add at least one entry`, `at most 30 entries`, `each name must be 1-40 characters`, `names cannot contain commas`, `duplicate name: <name>`, `at most 10 aliases per entry`, `each alias must be 1-40 characters`, `aliases cannot contain commas`.

- [ ] **Step 1: Write the failing tests**

Create `test/watch.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileWatch, matchWatch, entriesFromKeywords, validateEntries } from '../src/watch.js';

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
  const err = (input) => validateEntries(input).error;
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
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --test test/watch.test.js`
Expected: FAIL with `Cannot find module '.../src/watch.js'`.

- [ ] **Step 3: Write the implementation**

Create `src/watch.js`:

```js
// The Watch list: entries of { name, aliases }. An Article matches an entry when any alias
// appears in its title or Excerpt as a whole word (case-insensitive). `php` does not match `phishing`.

export const MAX_ENTRIES = 30;
export const MAX_ALIASES = 10;
export const MAX_LEN = 40;

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Builds each entry's regex once. Returns text -> matching entry names joined by "," (or null). */
export function compileWatch(entries) {
  const compiled = entries.map((e) => ({
    name: e.name,
    re: new RegExp(`(^|[^a-z0-9])(?:${e.aliases.map(escapeRegExp).join('|')})(?=[^a-z0-9]|$)`, 'i'),
  }));
  return (text) => {
    const hits = compiled.filter((c) => c.re.test(text)).map((c) => c.name);
    return hits.length ? hits.join(',') : null;
  };
}

export function matchWatch(entries, text) {
  return compileWatch(entries)(text);
}

/** First-run default: one entry per keyword of the WATCH_KEYWORDS var. */
export function entriesFromKeywords(csv) {
  const seen = new Set();
  const entries = [];
  for (const raw of String(csv || '').split(',')) {
    const name = raw.trim();
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    entries.push({ id: null, name, aliases: [name] });
  }
  return entries.slice(0, MAX_ENTRIES);
}

/** Checks the owner's input. Returns { ok: true, entries } (cleaned) or { ok: false, error }. */
export function validateEntries(input) {
  if (!Array.isArray(input) || input.length === 0) return { ok: false, error: 'add at least one entry' };
  if (input.length > MAX_ENTRIES) return { ok: false, error: `at most ${MAX_ENTRIES} entries` };
  const seen = new Set();
  const entries = [];
  for (const raw of input) {
    const name = typeof raw?.name === 'string' ? raw.name.trim() : '';
    if (name.length < 1 || name.length > MAX_LEN) return { ok: false, error: `each name must be 1-${MAX_LEN} characters` };
    if (name.includes(',')) return { ok: false, error: 'names cannot contain commas' };
    if (seen.has(name.toLowerCase())) return { ok: false, error: `duplicate name: ${name}` };
    seen.add(name.toLowerCase());
    const list = Array.isArray(raw.aliases) ? raw.aliases : String(raw.aliases ?? '').split(',');
    const aliases = list.map((a) => String(a).trim()).filter(Boolean);
    if (aliases.length > MAX_ALIASES) return { ok: false, error: `at most ${MAX_ALIASES} aliases per entry` };
    if (aliases.some((a) => a.length > MAX_LEN)) return { ok: false, error: `each alias must be 1-${MAX_LEN} characters` };
    if (aliases.some((a) => a.includes(','))) return { ok: false, error: 'aliases cannot contain commas' };
    entries.push({ name, aliases: aliases.length ? aliases : [name] });
  }
  return { ok: true, entries };
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `node --test test/watch.test.js`
Expected: PASS, 7 tests.

- [ ] **Step 5: Commit**

```bash
git add src/watch.js test/watch.test.js
git commit -m "Add Watch list entry matching and validation" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Storage and re-matching (`schema.sql`, `src/watch-store.js`)

**Files:**
- Modify: `schema.sql` (append)
- Create: `src/watch-store.js`
- Test: `test/watch-store.test.js`

**Interfaces:**
- Consumes: `entriesFromKeywords`, `compileWatch` (Task 1); `makeEnv` (prerequisite plan).
- Produces (exported from `src/watch-store.js`):
  - `RECENT_DAYS = 3`
  - `loadWatch(env): Promise<Array<{ id: number | null, name: string, aliases: string[] }>>` — the table's rows in `position` order; when the table is empty, `entriesFromKeywords(env.WATCH_KEYWORDS)`.
  - `saveWatch(env, entries): Promise<void>` — replaces the whole table in one batch (`entries` already validated).
  - `rematchRecent(env, entries): Promise<number>` — recomputes `items.watch_hit` for Articles fetched in the last `RECENT_DAYS` days, writing only changed rows; returns how many changed.

- [ ] **Step 1: Write the failing tests**

Create `test/watch-store.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadWatch, saveWatch, rematchRecent } from '../src/watch-store.js';
import { makeEnv } from './helpers/env.js';

async function addItem(env, id, title, raw, watchHit, daysAgo = 0) {
  const fetched = new Date(Date.now() - daysAgo * 864e5).toISOString();
  await env.DB.prepare(
    `INSERT INTO items (id, url, title, source, fetched_at, raw, watch_hit) VALUES (?, ?, ?, 'S', ?, ?, ?)`)
    .bind(id, `https://ex.com/${id}`, title, fetched, raw, watchHit).run();
}
const hit = async (env, id) =>
  (await env.DB.prepare('SELECT watch_hit FROM items WHERE id = ?').bind(id).first()).watch_hit;

test('loadWatch seeds from WATCH_KEYWORDS while the table is empty', async () => {
  const env = makeEnv({ WATCH_KEYWORDS: 'php, node.js' });
  assert.deepEqual(await loadWatch(env), [
    { id: null, name: 'php', aliases: ['php'] },
    { id: null, name: 'node.js', aliases: ['node.js'] },
  ]);
});

test('saved entries replace the seed, keep their order, and a later save replaces them', async () => {
  const env = makeEnv({ WATCH_KEYWORDS: 'php' });
  await saveWatch(env, [
    { name: 'Render', aliases: ['render.com', 'render hosting'] },
    { name: 'Medusa', aliases: ['medusa'] },
  ]);
  const got = await loadWatch(env);
  assert.deepEqual(got.map((e) => [e.name, e.aliases]), [
    ['Render', ['render.com', 'render hosting']],
    ['Medusa', ['medusa']],
  ]);
  assert.ok(got.every((e) => Number.isInteger(e.id)));

  await saveWatch(env, [{ name: 'Node.js', aliases: ['node.js'] }]);
  assert.deepEqual((await loadWatch(env)).map((e) => e.name), ['Node.js']);
});

test('rematchRecent updates recent Articles only, and only the ones that change', async () => {
  const env = makeEnv();
  await addItem(env, 1, 'Render outage', 'status at render.com', null);          // should become Render
  await addItem(env, 2, 'Old render.com news', 'x', null, 10);                    // too old: untouched
  await addItem(env, 3, 'Plain story', 'nothing', 'php');                         // flag removed
  await addItem(env, 4, 'Medusa store bug', 'x', 'Medusa');                       // already right
  const entries = [{ name: 'Render', aliases: ['render.com'] }, { name: 'Medusa', aliases: ['medusa'] }];

  assert.equal(await rematchRecent(env, entries), 2);
  assert.equal(await hit(env, 1), 'Render');
  assert.equal(await hit(env, 2), null);
  assert.equal(await hit(env, 3), null);
  assert.equal(await hit(env, 4), 'Medusa');
});

test('rematchRecent copes with an Article that has no Excerpt', async () => {
  const env = makeEnv();
  await addItem(env, 1, 'Medusa bug', null, null);
  assert.equal(await rematchRecent(env, [{ name: 'Medusa', aliases: ['medusa'] }]), 1);
  assert.equal(await hit(env, 1), 'Medusa');
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --test test/watch-store.test.js`
Expected: FAIL with `Cannot find module '.../src/watch-store.js'`.

- [ ] **Step 3: Add the table to `schema.sql`**

Append to the end of `schema.sql`:

```sql

CREATE TABLE IF NOT EXISTS watch_entries (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  name     TEXT NOT NULL,        -- shown on chips; this is what items.watch_hit stores
  aliases  TEXT NOT NULL,        -- comma separated match phrases (whole word, case-insensitive)
  position INTEGER NOT NULL      -- display order
);
```

- [ ] **Step 4: Write the implementation**

Create `src/watch-store.js`:

```js
import { entriesFromKeywords, compileWatch } from './watch.js';

export const RECENT_DAYS = 3;

/** The Watch list. Until the owner saves one in the app, it is built from the WATCH_KEYWORDS var. */
export async function loadWatch(env) {
  const { results } = await env.DB.prepare(
    'SELECT id, name, aliases FROM watch_entries ORDER BY position, id').all();
  if (!results.length) return entriesFromKeywords(env.WATCH_KEYWORDS);
  return results.map((r) => ({ id: r.id, name: r.name, aliases: r.aliases.split(',') }));
}

/** Replaces the whole list. `entries` must already be validated (see validateEntries). */
export async function saveWatch(env, entries) {
  const insert = env.DB.prepare('INSERT INTO watch_entries (name, aliases, position) VALUES (?, ?, ?)');
  await env.DB.batch([
    env.DB.prepare('DELETE FROM watch_entries'),
    ...entries.map((e, i) => insert.bind(e.name, e.aliases.join(','), i)),
  ]);
}

/** Re-checks Articles from the last RECENT_DAYS days against `entries`; returns how many changed. */
export async function rematchRecent(env, entries) {
  const since = new Date(Date.now() - RECENT_DAYS * 864e5).toISOString();
  const { results } = await env.DB.prepare(
    'SELECT id, title, raw, watch_hit FROM items WHERE fetched_at >= ?').bind(since).all();
  const match = compileWatch(entries);
  const changed = results
    .map((r) => ({ id: r.id, hit: match(`${r.title} ${r.raw ?? ''}`), old: r.watch_hit }))
    .filter((c) => c.hit !== c.old);
  if (changed.length) {
    const update = env.DB.prepare('UPDATE items SET watch_hit = ? WHERE id = ?');
    await env.DB.batch(changed.map((c) => update.bind(c.hit, c.id)));
  }
  return changed.length;
}
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `node --test test/watch-store.test.js`
Expected: PASS, 4 tests.

- [ ] **Step 6: Measure the CPU risk (gate)**

The spec flags that re-matching must fit the free plan's 10 ms CPU limit. Measure the worst realistic case, 300 Articles with 1.5 KB Excerpts against 11 entries of 2 aliases:

```bash
node --input-type=module -e "
import { compileWatch } from './src/watch.js';
const entries = Array.from({ length: 11 }, (_, i) => ({ name: 'E' + i, aliases: ['alias' + i + '.com', 'alias' + i + ' hosting'] }));
const text = ('lorem ipsum security flaw patch now ' .repeat(42)).slice(0, 1500);
const rows = Array.from({ length: 300 }, (_, i) => 'Title ' + i + ' ' + text);
const t0 = performance.now();
const match = compileWatch(entries);
for (const r of rows) match(r);
console.log('re-match 300 rows x 11 entries:', (performance.now() - t0).toFixed(2), 'ms');
"
```

Expected: a line like `re-match 300 rows x 11 entries: 2.xx ms`.
**Gate:** if it prints more than 6 ms, STOP and report the number to the owner before continuing — the spec's fallback (re-match in chunks) then needs a design decision. Otherwise continue.

- [ ] **Step 7: Commit**

```bash
git add schema.sql src/watch-store.js test/watch-store.test.js
git commit -m "Store the Watch list in D1 and re-match recent Articles" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 3: The pipeline uses the stored list (`src/index.js`)

**Files:**
- Modify: `src/index.js` (imports; remove `watchList`/`matchWatch` at lines 23-32; `collect` at lines 36-59; `buildDigest` `writeDigest` call; `/api/digest` response)
- Modify: `test/parse.test.js` (remove the old watch test and its import)
- Test: `test/watch-pipeline.test.js`

**Interfaces:**
- Consumes: `loadWatch` (Task 2), `compileWatch` (Task 1), `makeEnv`, `DIGEST_STEP` export (prerequisite plan).
- Produces: `runStep(env, 0)` stores `watch_hit` as entry names from the stored list; `GET /api/digest` returns `watch` as the list of entry names; the Brief prompt receives the entry names.

- [ ] **Step 1: Write the failing test**

Create `test/watch-pipeline.test.js`:

```js
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { runStep } from '../src/index.js';
import { saveWatch } from '../src/watch-store.js';
import { makeEnv } from './helpers/env.js';

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

function rss(items) {
  const now = new Date().toUTCString();
  return `<rss><channel>${items.map(([title, desc, link]) =>
    `<item><title>${title}</title><link>${link}</link><pubDate>${now}</pubDate>
     <description>${desc}</description></item>`).join('')}</channel></rss>`;
}

test('collection flags Articles with the stored Watch list, by entry name', async () => {
  globalThis.fetch = async () => new Response(rss([
    ['Outage hits deploys', 'Status page at render.com is red', 'https://ex.com/1'],
    ['Browser render bug', 'A rendering glitch in a browser', 'https://ex.com/2'],
  ]));
  const env = makeEnv({
    WATCH_KEYWORDS: 'php',
    AI: { run: async () => ({ response: '[{"i":0,"summary":"S","severity":"high","tags":["x"]},{"i":1,"summary":"S","severity":"low","tags":["y"]}]' }) },
  });
  await saveWatch(env, [{ name: 'Render', aliases: ['render.com', 'render hosting'] }]);

  const r = await runStep(env, 0);

  assert.equal(r.added, 2);
  const { results } = await env.DB.prepare('SELECT url, watch_hit FROM items ORDER BY url').all();
  assert.deepEqual(results, [
    { url: 'https://ex.com/1', watch_hit: 'Render' },
    { url: 'https://ex.com/2', watch_hit: null },
  ]);
});

test('/api/digest reports the entry names as the watch list', async () => {
  const { default: worker } = await import('../src/index.js');
  const env = makeEnv();
  await saveWatch(env, [{ name: 'Render', aliases: ['render.com'] }, { name: 'Medusa', aliases: ['medusa'] }]);
  const res = await worker.fetch(new Request('http://x/api/digest'), env);
  assert.deepEqual((await res.json()).watch, ['Render', 'Medusa']);
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test test/watch-pipeline.test.js`
Expected: FAIL — the first test gets `watch_hit: null` for ex.com/1 (the pipeline still reads `WATCH_KEYWORDS=php`); the second gets `['php']`-style or `[]` names.

- [ ] **Step 3: Update `src/index.js`**

Add to the imports at the top:

```js
import { compileWatch } from './watch.js';
import { loadWatch } from './watch-store.js';
```

Delete `watchList` and `matchWatch` (the two blocks between `localDay` and `// ---- pipeline`).

In `collect`, replace `const keywords = watchList(env);` with:

```js
  const match = compileWatch(await loadWatch(env));
```

and replace the `matchWatch(keywords, \`${it.title} ${it.raw}\`)` argument with:

```js
        match(`${it.title} ${it.raw}`))));
```

so the batch reads:

```js
    await env.DB.batch(items.map((it) =>
      stmt.bind(it.url, it.title, it.source, it.published, now, it.raw,
        match(`${it.title} ${it.raw}`))));
```

In `buildDigest`, replace `await writeDigest(env, results, env.WATCH_KEYWORDS)` with:

```js
    ? await writeDigest(env, results, (await loadWatch(env)).map((e) => e.name).join(', '))
```

In `api`, in the `/api/digest` branch, replace `watch: watchList(env)` with:

```js
    return json({ digest: row, days, watch: (await loadWatch(env)).map((e) => e.name) });
```

- [ ] **Step 4: Remove the old unit test**

In `test/parse.test.js`: delete the line `import { matchWatch } from '../src/index.js';` and the whole `test('watch keywords match whole words only', …)` block (its cases now live in `test/watch.test.js`).

- [ ] **Step 5: Run the whole test suite**

Run: `npm test`
Expected: PASS — every test from earlier tasks and the two new pipeline tests. No file still imports `matchWatch` from `src/index.js` (`grep -rn "matchWatch" src test` shows only `src/watch.js` and `test/watch.test.js`).

- [ ] **Step 6: Commit**

```bash
git add src/index.js test/parse.test.js test/watch-pipeline.test.js
git commit -m "Pipeline matches Articles against the stored Watch list" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 4: `GET` / `PUT /api/watch` (`src/index.js`)

**Files:**
- Modify: `src/index.js` (imports; new route in `api`)
- Test: `test/watch-api.test.js`

**Interfaces:**
- Consumes: `validateEntries` (Task 1); `loadWatch`, `saveWatch`, `rematchRecent` (Task 2); `authorized` (already in `src/index.js`).
- Produces:
  - `GET /api/watch` → `200 { entries: [{ id, name, aliases }] }` (public).
  - `PUT /api/watch` with `Authorization: Bearer <ADMIN_TOKEN>` and JSON body `{ entries: [{ name, aliases }] }` → `200 { entries, rematched }` where `rematched` is the number of recent Articles whose flag changed; `401 { error: 'unauthorized' }` without a valid token; `400 { error }` for invalid JSON (`invalid JSON`) or a validation error from `validateEntries`; any other method → `405`.

- [ ] **Step 1: Write the failing tests**

Create `test/watch-api.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { makeEnv } from './helpers/env.js';

const put = (env, body, token = 'secret') => worker.fetch(new Request('http://x/api/watch', {
  method: 'PUT',
  headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
  body: typeof body === 'string' ? body : JSON.stringify(body),
}), env);
const get = (env) => worker.fetch(new Request('http://x/api/watch'), env);

test('GET returns the seeded list before anything is saved', async () => {
  const env = makeEnv({ WATCH_KEYWORDS: 'php' });
  const res = await get(env);
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).entries, [{ id: null, name: 'php', aliases: ['php'] }]);
});

test('PUT without a valid token is rejected and changes nothing', async () => {
  const env = makeEnv({ WATCH_KEYWORDS: 'php' });
  assert.equal((await put(env, { entries: [{ name: 'Render' }] }, null)).status, 401);
  assert.equal((await put(env, { entries: [{ name: 'Render' }] }, 'wrong')).status, 401);
  assert.deepEqual((await (await get(env)).json()).entries.map((e) => e.name), ['php']);
});

test('PUT saves the list, and GET returns it', async () => {
  const env = makeEnv();
  const res = await put(env, { entries: [
    { name: 'Render', aliases: 'render.com, render hosting' },
    { name: 'Medusa' },
  ] });
  assert.equal(res.status, 200);
  const saved = await res.json();
  assert.deepEqual(saved.entries.map((e) => [e.name, e.aliases]),
    [['Render', ['render.com', 'render hosting']], ['Medusa', ['Medusa']]]);
  assert.deepEqual((await (await get(env)).json()).entries.map((e) => e.name), ['Render', 'Medusa']);
});

test('PUT re-matches recent Articles and reports how many changed', async () => {
  const env = makeEnv();
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO items (id, url, title, source, fetched_at, raw) VALUES (1, 'https://ex.com/1', 'Medusa store bug', 'S', ?, 'x')`)
    .bind(now).run();
  const saved = await (await put(env, { entries: [{ name: 'Medusa', aliases: ['medusa'] }] })).json();
  assert.equal(saved.rematched, 1);
  const row = await env.DB.prepare('SELECT watch_hit FROM items WHERE id = 1').first();
  assert.equal(row.watch_hit, 'Medusa');
});

test('PUT rejects bad input with a message and keeps the old list', async () => {
  const env = makeEnv({ WATCH_KEYWORDS: 'php' });
  let res = await put(env, { entries: [] });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'add at least one entry');
  res = await put(env, { entries: [{ name: 'a,b' }] });
  assert.equal((await res.json()).error, 'names cannot contain commas');
  res = await put(env, 'not json');
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'invalid JSON');
  assert.deepEqual((await (await get(env)).json()).entries.map((e) => e.name), ['php']);
});

test('other methods are not allowed', async () => {
  const res = await worker.fetch(new Request('http://x/api/watch', { method: 'DELETE' }), makeEnv());
  assert.equal(res.status, 405);
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --test test/watch-api.test.js`
Expected: FAIL — `GET /api/watch` returns 404 (`not found`), so the first assertion `200` fails.

- [ ] **Step 3: Write the implementation**

In `src/index.js`, change the imports added in Task 3 to:

```js
import { compileWatch, validateEntries } from './watch.js';
import { loadWatch, saveWatch, rematchRecent } from './watch-store.js';
```

In `api`, add this route directly before the `if (p === '/api/run' && req.method === 'POST')` block:

```js
  if (p === '/api/watch') {
    if (req.method === 'GET') return json({ entries: await loadWatch(env) });
    if (req.method === 'PUT') {
      if (!authorized(req, env)) return json({ error: 'unauthorized' }, 401);
      let body;
      try { body = await req.json(); } catch { return json({ error: 'invalid JSON' }, 400); }
      const checked = validateEntries(body?.entries);
      if (!checked.ok) return json({ error: checked.error }, 400);
      await saveWatch(env, checked.entries);
      const rematched = await rematchRecent(env, checked.entries);
      return json({ entries: await loadWatch(env), rematched });
    }
    return json({ error: 'method not allowed' }, 405);
  }
```

- [ ] **Step 4: Run the whole test suite**

Run: `npm test`
Expected: PASS — all tests including the 6 new API tests.

- [ ] **Step 5: Commit**

```bash
git add src/index.js test/watch-api.test.js
git commit -m "Add GET and PUT /api/watch" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 5: "My stack" screen in the app, plus docs

**Files:**
- Modify: `public/index.html` (header button; dialog before the `<script>`)
- Modify: `public/app.js` (`ensureToken`; `runAll` token lines; new dialog code)
- Modify: `public/style.css` (append)
- Modify: `public/sw.js` (cache version)
- Modify: `README.md`, `GLOSSARY.md`

**Interfaces:**
- Consumes: `GET`/`PUT /api/watch` (Task 4); existing `getToken`, `setToken`, `getJSON`, `load`, `status`, `state` in `public/app.js`.
- Produces: nothing for later tasks.

- [ ] **Step 1: Add the button and dialog to `public/index.html`**

In `<div class="actions">`, add this button before the `<select id="day">`:

```html
      <button id="stack-btn" class="icon-btn" aria-label="My stack" title="My stack">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 3 8l9 5 9-5-9-5Z"/><path d="m3 13 9 5 9-5"/></svg>
      </button>
```

Add this dialog just before the `<script src="/app.js" type="module"></script>` line:

```html
  <dialog id="stack" aria-label="My stack">
    <form id="stack-form">
      <h2>My stack</h2>
      <p class="hint">News that mentions any match phrase is flagged and listed first. Matching is whole-word,
        ignoring case: <code>php</code> won't match "phishing". For names that are also common words, use a
        specific phrase, e.g. <code>render.com</code> instead of <code>render</code>.</p>
      <div id="stack-rows"></div>
      <p id="stack-error" class="error" role="alert" hidden></p>
      <div class="dialog-actions">
        <button type="button" id="stack-add" class="btn-ghost">Add</button>
        <button type="button" id="stack-cancel" class="btn-ghost">Cancel</button>
        <button type="submit" class="btn">Save</button>
      </div>
    </form>
  </dialog>
```

- [ ] **Step 2: Add the dialog logic to `public/app.js`**

Directly after the `setToken` function, add a shared token helper:

```js
async function ensureToken() {
  const saved = getToken();
  if (saved) return saved;
  return prompt('Admin token (the ADMIN_TOKEN secret you set on the Worker):') || null;
}
```

In `runAll`, replace these four lines:

```js
  let token = getToken();
  if (!token) {
    token = prompt('Admin token (the ADMIN_TOKEN secret you set on the Worker):');
    if (!token) return;
  }
```

with:

```js
  const token = await ensureToken();
  if (!token) return;
```

Insert this block immediately before the line `if ('serviceWorker' in navigator)`:

```js
// ---- My stack (Watch list editor) ---------------------------------------------

const stackDlg = $('#stack');

function stackRow(name = '', aliases = '') {
  const row = document.createElement('div');
  row.className = 'stack-row';
  const n = document.createElement('input');
  n.placeholder = 'Name, e.g. Render'; n.value = name; n.maxLength = 40; n.setAttribute('aria-label', 'Name');
  const a = document.createElement('input');
  a.placeholder = 'Match phrases, comma separated'; a.value = aliases; a.setAttribute('aria-label', 'Match phrases');
  const x = document.createElement('button');
  x.type = 'button'; x.className = 'btn-ghost'; x.textContent = 'Remove'; x.onclick = () => row.remove();
  row.append(n, a, x);
  return row;
}

$('#stack-btn').onclick = async () => {
  try {
    const { entries } = await getJSON('/api/watch');
    $('#stack-rows').replaceChildren(...entries.map((e) => stackRow(e.name, e.aliases.join(', '))));
    $('#stack-error').hidden = true;
    stackDlg.showModal();
  } catch (e) {
    status('Could not load your stack: ' + e.message);
  }
};
$('#stack-add').onclick = () => $('#stack-rows').append(stackRow());
$('#stack-cancel').onclick = () => stackDlg.close();

$('#stack-form').onsubmit = async (e) => {
  e.preventDefault();
  const err = $('#stack-error');
  const fail = (msg) => { err.textContent = msg; err.hidden = false; };
  const token = await ensureToken();
  if (!token) return;
  const entries = [...document.querySelectorAll('.stack-row')]
    .map((row) => { const [n, a] = row.querySelectorAll('input'); return { name: n.value, aliases: a.value }; })
    .filter((en) => en.name.trim() || en.aliases.trim());
  const r = await fetch('/api/watch', {
    method: 'PUT',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ entries }),
  });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) { setToken(''); return fail('Wrong admin token. Try again.'); }
  if (!r.ok) return fail(j.error || `HTTP ${r.status}`);
  setToken(token);
  stackDlg.close();
  await load(state.day);
};
```

- [ ] **Step 3: Append styles to `public/style.css`**

```css
dialog { width: min(92vw, 560px); max-height: 88vh; overflow: auto; background: var(--card); color: var(--text);
  border: 1px solid var(--line); border-radius: 14px; padding: 16px; }
dialog::backdrop { background: rgb(0 0 0 / .5); }
dialog h2 { margin: 0 0 6px; font-size: 17px; }
.hint { margin: 0 0 12px; font-size: 13px; color: var(--muted); }
.hint code { background: var(--low-soft); border-radius: 4px; padding: 0 4px; }
.stack-row { display: grid; grid-template-columns: 1fr 1.6fr auto; gap: 6px; margin-bottom: 8px; }
.stack-row input { min-width: 0; font: inherit; color: inherit; background: var(--bg);
  border: 1px solid var(--line); border-radius: 8px; padding: 6px 8px; }
.btn-ghost { background: none; border: 1px solid var(--line); border-radius: 10px; padding: 7px 12px; cursor: pointer; }
.dialog-actions { display: flex; gap: 8px; justify-content: flex-end; margin-top: 12px; }
.error { color: var(--crit); font-size: 14px; margin: 8px 0 0; }
@media (max-width: 480px) { .stack-row { grid-template-columns: 1fr 1fr; } .stack-row .btn-ghost { grid-column: 1 / -1; } }
```

- [ ] **Step 4: Bump the service-worker cache in `public/sw.js`**

If the tappable-Brief plan is already done, line 2 reads `const CACHE = 'instanews-v2';`; change it to `'instanews-v3'`. If it reads `'instanews-v1'`, change it to `'instanews-v2'`. (A new version makes installed copies fetch the new `app.js`, `index.html` and CSS.)

- [ ] **Step 5: Update the docs**

In `README.md`, in the "Customize" table, replace the `WATCH_KEYWORDS` row with:

```
| `WATCH_KEYWORDS` | first-time default for your stack, e.g. `wordpress,nginx,php,laravel`. Once you save a list in the app (**My stack** button), the app's list is used instead and this var is ignored. |
```

Directly after that table's following bullet list ends (before the `## Telegram` heading), add:

```markdown
### My stack (Watch list)

Tap the layers button in the app to choose the technologies you follow. Each entry has a **name** (shown
on the ⚑ chip) and **match phrases**. Matching is whole-word and ignores case. Examples:

| Name | Match phrases |
|---|---|
| Node.js | `node.js, nodejs, node js` |
| Render | `render.com, render hosting` |
| Medusa | `medusa, medusajs` |

For a name that is also a common word, use specific phrases (`render.com`, not `render`). Saving asks for
your admin token the first time; stories from the last 3 days are re-checked right away.

**Upgrading an existing deployment:** run `npm run db:init` once more. It only creates the new
`watch_entries` table (everything else already exists), so it is safe to repeat.
```

In `GLOSSARY.md`, replace the Watch list definition line:

```
The owner's chosen keywords naming the software their site runs on.
```

with:

```
The owner's chosen entries naming the software their site runs on. Each entry has a name and one or
more match phrases (aliases), and the owner edits the list in the app.
```

- [ ] **Step 6: Try it in the browser**

Run: `npm run db:init:local` (creates the new table locally), then `npm run dev` and open `http://localhost:8787`. The admin token is the `ADMIN_TOKEN` value in `.dev.vars`.
Check each of these:
  - Tap the layers button: the dialog opens listing the seeded `WATCH_KEYWORDS` entries (name and phrases).
  - Add a row `Render` / `render.com, render hosting`, press Save, enter the admin token: the dialog closes and the header subtitle now reads `Watching: …, Render`.
  - Open the dialog again: the saved list is shown, including `Render`; Save with a wrong token shows "Wrong admin token. Try again." and keeps the dialog open.
  - Remove every row and Save: the inline error `add at least one entry` appears and the dialog stays open.
  - Add two rows with the same name and Save: `duplicate name: …` appears.
  - Browser console has no errors; at a 375 px wide viewport the rows stack and nothing scrolls sideways.
Stop the dev server afterwards.

- [ ] **Step 7: Run the tests and commit**

Run: `npm test`
Expected: PASS.

```bash
git add public/index.html public/app.js public/style.css public/sw.js README.md GLOSSARY.md
git commit -m "Add My stack screen to edit the Watch list in the app" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

## Self-review (against the spec)

- Storage table, seeding from `WATCH_KEYWORDS` while empty, re-running `db:init` to upgrade: Task 2 + Task 5 (README).
- Matching per alias, whole-word, case-insensitive, names stored in `watch_hit`, downstream unchanged: Task 1, Task 3.
- `GET /api/watch`, `PUT /api/watch` with token, limits, 400/401: Task 1 (limits) + Task 4. `/api/digest` still returns `watch` as names: Task 3.
- Re-match of the last 3 days in one batch; CPU risk measured with a gate: Task 2 steps 3-6.
- PWA "My stack" screen, token on first save, hint about ambiguous names: Task 5.
- Testing list (aliases, whole-word edges, names not aliases, seeding, limits, 401, re-match): Tasks 1-4. These API tests are the first Worker-level tests the main spec called for.
- Documentation: README examples (Render, Medusa style) and GLOSSARY line: Task 5.
- Deliberate choices not in the spec text: at least 1 entry is required (an empty table would silently fall back to the `WATCH_KEYWORDS` seed, so "clear all" is rejected instead); duplicate names are rejected (case-insensitive) so a name is not stored twice in `watch_hit`.
- Names used consistently: `compileWatch`, `matchWatch`, `entriesFromKeywords`, `validateEntries`, `loadWatch`, `saveWatch`, `rematchRecent`, `RECENT_DAYS`, `makeEnv`.
