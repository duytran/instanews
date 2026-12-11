# Topics (Worker) Implementation Plan

> **For agentic workers:** Implement this plan task-by-task, in order — one fresh subagent per task (recommended) or inline in one session. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Worker collects, summarizes and briefs per **Topic** (Security and AI to start), with Topics and their RSS Sources configurable through an API.

**Architecture:** Topics, Sources and per-Topic Watch entries live in D1. A collection tick picks the next Source not yet collected today (state in D1, not the cron minute), stores Articles with duplicate merging, and summarizes pending Articles per Topic. The 23:00 UTC tick writes one Brief made of one section per Topic. The PWA is Plan B (`2026-12-11-topics-pwa.md`) and is built after this plan.

**Tech Stack:** Cloudflare Workers, D1, Workers AI, TypeScript (strict, no `any`), Vitest in workerd.

Spec: `docs/specs/2026-12-11-topics-design.md`.

## Global Constraints

- Free plan only: 10 ms CPU per Worker run, 10,000 Workers AI neurons/day (ADR 0002). One Source per collection tick.
- Never fetch article pages; feeds only (ADR 0001). Sources are RSS/Atom URLs, plus the built-in CISA KEV list.
- Never import or add named non-function exports in `src/index.ts` (Cloudflare rejects them). Put shared constants in other files.
- Strict TypeScript, no `any`. Tests are `.ts` in `test/` and run with `npm test`.
- `schema.sql` must stay idempotent (`CREATE TABLE IF NOT EXISTS` only). Changes to existing tables go in `migrations/`.
- Use the project's glossary terms (Topic, Source, Article, Excerpt, Summary, Brief, Act now, Worth knowing, Watch list, Watch match, Morning run).
- End every commit message with the `Co-Authored-By` line given in the session's attribution reminder.
- Verification for every task: `npx tsc -p tsconfig.worker.json && npx tsc -p tsconfig.test.json && npm test`. (`npm run typecheck` also covers the PWA, which Plan B fixes, so it is allowed to be red between Plan A task 6 and Plan B.)

## File Structure

| File | Responsibility |
|---|---|
| `shared/types.ts` (modify) | JSON shapes shared by Worker and PWA |
| `shared/rank.ts` (create) | One ranking for severity and importance labels |
| `schema.sql` (modify), `migrations/0001-topics.sql` (create) | New tables and columns |
| `src/dedupe.ts` (create) | `canonicalUrl`, `titleKey` (pure) |
| `src/day.ts` (create) | `localDay` |
| `src/topics.ts` (create) | starter Topics, seeding, load/save Topics, due-Source bookkeeping |
| `src/topic-config.ts` (create) | validation of Topic edits |
| `src/watch-store.ts` (modify) | Watch entries per Topic |
| `src/collect.ts` (create) | collect the next due Source, store Articles with duplicate merging |
| `src/summarize.ts` (create) | summarize pending Articles per Topic |
| `src/brief-build.ts` (create) | write the Brief, one section per Topic |
| `src/ai.ts` (modify) | Topic-aware prompts |
| `src/index.ts` (modify), `src/sources.ts` (delete) | API, cron, `runStep` |
| `test/helpers/feeds.ts` (create) | fake RSS feeds |

---

### Task 1: Record the decisions (docs only)

**Files:**
- Modify: `docs/specs/2026-12-11-topics-design.md`, `GLOSSARY.md`, `docs/adr/0003-morning-run-in-small-steps.md`
- Create: `docs/adr/0006-topic-is-the-unit-of-configuration.md`

- [ ] **Step 1: Mark the spec approved and record the owner's defaults.** In the spec, change `Status:` to `approved by the owner on 2026-12-11; open questions settled with the defaults below`. Replace the "Open questions for the owner" section with:

```markdown
## Settled with the owner's approval

1. **Watch list** keeps its name, now per Topic (no rename).
2. Anthropic is not in the AI starter list (no RSS feed). The owner adds one in the app if one appears.
3. Wording `must-read / good-to-know / skip` is kept for non-security Topics.
4. The MVP ships the plain UI; a design pass comes later.

## Implementation notes that refine this spec

- The importance label is stored in the existing `items.severity` column. `topics.scale`
  (`severity` or `importance`) says which set of labels a Topic uses. There is no `importance` column.
- A Source that fails is marked collected for the day and is not retried until the next morning or a
  Refresh. Its `fail_streak` counts failed mornings; 3 flags it in Settings.
- `GET/PUT /api/topics` replaces `/api/watch`. A Topic's Sources and Watch entries are saved together.
- The new Brief is stored as one `brief_sections` row per Topic per day. `digests.body` is empty for
  new Briefs; Briefs from before this change have no sections and are shown as Security.
- A story reported by two Sources in different Topics belongs to the Topic that stored it first
  (`items.url` stays globally unique).
```

- [ ] **Step 2: Write ADR 0006.**

```markdown
# A Topic is the unit of configuration

InstaNews started as a security-only app with Sources hard-coded in `src/feeds.ts`. The owner wants
AI news too, and more Topics later, without code changes. So a **Topic** (name, Sources, Watch list,
and a one-line focus the AI ranks by) is stored in D1 and edited in the app. Security is just the
first Topic. The Brief has one section per Topic.

Rejected: one global Watch list and one global Source list (cannot tell which Source belongs to which
subject, so ranking and the Brief cannot be per subject); a Brief per Topic with tabs (more taps to
read one morning's news).

## Consequences

- Every Article, Source and Watch entry belongs to a Topic.
- Topic count is capped by the `MAX_TOPICS` var to protect the free-plan AI budget.
- Starter Topics are seeded in code the first time the Worker sees an empty `topics` table.
```

- [ ] **Step 3: Amend ADR 0003.** Append to its Consequences section:

```markdown
- **Amended 2026-12-11 (ADR 0006):** collection ticks run every 2 minutes (`*/2 22 * * *`) and each tick
  collects the next Source not yet collected today, chosen from D1, not from the cron minute. The
  Brief is still written by the `0 23 * * *` cron, matched by its exact string.
```
Also delete the earlier consequence bullet "The step number comes from the cron minute, …" and replace it with "Changing the Brief's time means changing the cron string in the code too."

- [ ] **Step 4: Update GLOSSARY.md.** Add this block under `## Language`, before `### News`:

```markdown
### Topics

**Topic**:
A subject the owner follows, such as Security or AI. A Topic has a name, its Sources, a Watch list, and a
one-line focus that tells the AI what matters. The owner edits Topics in the app.
_Avoid_: category, channel, feed group
```
Replace the **Source** definition body with: `A publisher whose news InstaNews reads through an RSS or Atom feed the owner pasted (CISA's list is built in for Security). A Source belongs to one Topic.` Replace the **Watch list** definition with: `The owner's chosen entries, per Topic, naming the things that matter to them. Each entry has a name and one or more match phrases (aliases), and the owner edits the list in the app.` Replace the **Severity** definition with: `How urgent an Article is for its Topic. Security uses critical, high, medium, low or info; other Topics use must-read, good-to-know or skip.` Replace the **Brief** definition with: `The once-a-day message for one local day, with one section per Topic, each split into Act now and Worth knowing.`

- [ ] **Step 5: Commit.**

```bash
git add docs GLOSSARY.md
git commit -m "docs: record the Topics design decisions"
```

---

### Task 2: Duplicate-merging helpers

**Files:**
- Create: `src/dedupe.ts`, `test/dedupe.test.ts`

**Interfaces:**
- Produces: `canonicalUrl(raw: string): string`, `titleKey(title: string): string`

- [ ] **Step 1: Write the failing test** `test/dedupe.test.ts`:

```ts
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
```

- [ ] **Step 2: Run it.** `npx vitest run test/dedupe.test.ts` → FAIL (module not found).

- [ ] **Step 3: Implement** `src/dedupe.ts`:

```ts
// Helpers for recognising the same story reported by two Sources.

const TRACKING = /^(utm_|fbclid$|gclid$|ref$)/i;

/** The Article URL without tracking noise, so the same page always has one spelling. */
export function canonicalUrl(raw: string): string {
  try {
    const u = new URL(raw);
    u.hash = '';
    for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
    u.hostname = u.hostname.replace(/^www\./, '');
    const s = u.toString();
    return u.pathname === '/' ? s : s.replace(/\/(\?|$)/, '$1');
  } catch {
    return raw;
  }
}

/** A title reduced to lowercase words, without a trailing " - Publisher" or " | Publisher". */
export function titleKey(title: string): string {
  return title.toLowerCase()
    .replace(/\s+[-–|]\s+[^-–|]{2,40}$/, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
```

- [ ] **Step 4: Run it.** `npx vitest run test/dedupe.test.ts` → PASS.

- [ ] **Step 5: Commit.**

```bash
git add src/dedupe.ts test/dedupe.test.ts
git commit -m "feat: add helpers that recognise the same story from two Sources"
```

---

### Task 3: Schema, types and the Topic store

**Files:**
- Modify: `schema.sql`, `shared/types.ts`, `test/setup.ts`, `package.json`, `wrangler.jsonc`, `test/helpers/env.ts`, `src/watch-store.ts`, `test/watch-store.test.ts`
- Create: `migrations/0001-topics.sql`, `shared/rank.ts`, `src/day.ts`, `src/topics.ts`, `test/topics-store.test.ts`

**Interfaces:**
- Produces (`src/topics.ts`): `STARTER_TOPICS`, `ensureSeeded(env)`, `loadTopics(env): Promise<TopicConfig[]>`, `nextSource(env, day): Promise<DueSource | null>`, `remainingSources(env, day): Promise<number>`, `markCollected(env, id, day, ok): Promise<void>`, `resetCollected(env): Promise<void>`; `saveTopics` comes in Task 7.
- Produces (`src/watch-store.ts`): `loadWatch(env, topicId)`, `watchStatements(env, topicId, entries): D1PreparedStatement[]`, `rematchRecent(env, topicId, entries): Promise<number>`.
- Produces (`src/day.ts`): `localDay(env: Pick<Env,'TZ_OFFSET_HOURS'>, ms?: number): string`.
- Produces (`shared/rank.ts`): `rankOf(label: string | null | undefined): number`.

- [ ] **Step 1: Extend `schema.sql`.** Replace the `items` and `digests` tables and add the new ones (keep `watch_entries` but add its column):

```sql
CREATE TABLE IF NOT EXISTS items (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  url         TEXT NOT NULL UNIQUE,
  title       TEXT NOT NULL,
  source      TEXT NOT NULL,
  published   TEXT,              -- ISO date from the feed
  fetched_at  TEXT NOT NULL,     -- ISO date we stored it
  raw         TEXT,              -- feed description (trimmed)
  summary     TEXT,              -- AI summary (null until summarized)
  severity    TEXT,              -- the Topic's label: critical..info, or must-read | good-to-know | skip
  tags        TEXT,              -- comma separated
  watch_hit   TEXT,              -- matched Watch entry names, comma separated
  topic_id    INTEGER,           -- the Topic this Article belongs to
  title_key   TEXT,              -- normalized title, for merging the same story from two Sources
  also_in     TEXT               -- other Sources that reported it, comma separated
);
CREATE INDEX IF NOT EXISTS idx_items_fetched ON items(fetched_at DESC);

CREATE TABLE IF NOT EXISTS digests (
  day        TEXT PRIMARY KEY,   -- YYYY-MM-DD (local day)
  body       TEXT NOT NULL,      -- '' for Briefs with sections; the whole Brief for older ones
  item_count INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  status     TEXT                -- e.g. "1 source failed: BleepingComputer"; null when all went well
);

CREATE TABLE IF NOT EXISTS watch_entries (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  name     TEXT NOT NULL,
  aliases  TEXT NOT NULL,
  position INTEGER NOT NULL,
  topic_id INTEGER
);

CREATE TABLE IF NOT EXISTS topics (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  slug     TEXT NOT NULL UNIQUE,
  name     TEXT NOT NULL,
  focus    TEXT NOT NULL DEFAULT '',     -- one line: what matters to the owner in this Topic
  scale    TEXT NOT NULL DEFAULT 'importance',  -- 'severity' | 'importance'
  position INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sources (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  topic_id      INTEGER NOT NULL,
  name          TEXT NOT NULL,
  url           TEXT NOT NULL,
  kind          TEXT NOT NULL DEFAULT 'rss',   -- 'rss' | 'cisa'
  position      INTEGER NOT NULL,
  fail_streak   INTEGER NOT NULL DEFAULT 0,    -- failed mornings in a row
  fail_day      TEXT,                          -- last local day counted in fail_streak
  last_ok       TEXT,
  collected_day TEXT                           -- last local day this Source was collected
);

CREATE TABLE IF NOT EXISTS brief_sections (
  day        TEXT NOT NULL,
  topic_id   INTEGER NOT NULL,
  position   INTEGER NOT NULL,
  body       TEXT NOT NULL,
  item_count INTEGER NOT NULL,
  PRIMARY KEY (day, topic_id)
);
```

- [ ] **Step 2: Create `migrations/0001-topics.sql`** for an existing database (run once; a fresh database gets these columns from `schema.sql` and must not run it):

```sql
ALTER TABLE items ADD COLUMN topic_id INTEGER;
ALTER TABLE items ADD COLUMN title_key TEXT;
ALTER TABLE items ADD COLUMN also_in TEXT;
ALTER TABLE watch_entries ADD COLUMN topic_id INTEGER;
ALTER TABLE digests ADD COLUMN status TEXT;
```
In `package.json` scripts add: `"db:migrate": "wrangler d1 execute instanews --remote --file=migrations/0001-topics.sql"`. Deployers of an existing database run `npm run db:migrate` then `npm run db:init`.

- [ ] **Step 3: Update `test/setup.ts`** so the cleanup list reads `['items', 'digests', 'watch_entries', 'topics', 'sources', 'brief_sections']`.

- [ ] **Step 4: Add the `MAX_TOPICS` var.** In `wrangler.jsonc` `vars` add `"MAX_TOPICS": "5",` with the comment `// Most Topics the app allows (each one costs AI calls on the free plan).` Run `npm run types`. In `test/helpers/env.ts` `makeEnv` add `MAX_TOPICS: '5',`.

- [ ] **Step 5: Extend `shared/types.ts`** (additive; keep the existing Watch types until Plan B). Add:

```ts
export type Scale = 'severity' | 'importance';

export interface TopicSummary {
  id: number;
  slug: string;
  name: string;
  focus: string;
  scale: Scale;
}

export interface SourceInfo {
  id: number;
  name: string;
  url: string;
  kind: 'rss' | 'cisa';
  fail_streak: number;
}

/** A Topic with its Sources and Watch list, as GET /api/topics lists it. */
export interface TopicConfig extends TopicSummary {
  sources: SourceInfo[];
  watch: WatchEntry[];
}

/** One Topic's part of a Brief. */
export interface BriefSectionData {
  topic: TopicSummary;
  body: string;
  item_count: number;
}

/** GET /api/topics */
export interface TopicsReply {
  topics: TopicConfig[];
  max_topics: number;
}

/** What the app sends when saving one Topic. `id` is null for a new Topic. */
export interface TopicDraft {
  id: number | null;
  name: string;
  focus: string;
  sources: { name: string; url: string }[];
  watch: WatchEntryDraft[];
}

/** PUT /api/topics, request body */
export interface TopicsSaveRequest {
  topics: TopicDraft[];
}

/** PUT /api/topics, reply */
export interface TopicsSaveReply extends TopicsReply {
  rematched: number;
}

export type Phase = 'collect' | 'digest';
```
Change `Article` to add `topic_id: number; also_in: string | null;`. Change `Brief` to add `status: string | null;`. Change `DigestReply` to:

```ts
export interface DigestReply {
  digest: Brief | null;
  sections: BriefSectionData[];
  days: { day: string; item_count: number }[];
  watch: string[];
}
```
Replace `StepReport` and `RunReply` with:

```ts
/** What one pipeline step reports (POST /api/run). */
export interface StepReport {
  phase: Phase;
  source?: string;
  topic?: string;
  added?: number;
  summarized?: number;
  error?: string | null;
  day?: string;
  count?: number;
  /** Sources still to collect today; the app keeps calling `collect` until this is 0. */
  remaining: number;
}

export type RunReply = StepReport;
```

- [ ] **Step 6: Create `shared/rank.ts`:**

```ts
// One ranking for every Topic's labels, most urgent first. Unknown labels sort last.
const RANK: Record<string, number> = {
  critical: 0, 'must-read': 0, high: 1, medium: 2, 'good-to-know': 2, low: 3, info: 4, skip: 4,
};

export const rankOf = (label: string | null | undefined): number => RANK[label ?? ''] ?? 5;
```

- [ ] **Step 7: Create `src/day.ts`** (moved out of `index.ts`):

```ts
/** The local day (YYYY-MM-DD) for the owner's time zone. */
export function localDay(env: Pick<Env, 'TZ_OFFSET_HOURS'>, ms = Date.now()): string {
  const off = Number(env.TZ_OFFSET_HOURS || 0) * 3600e3;
  return new Date(ms + off).toISOString().slice(0, 10);
}
```

- [ ] **Step 8: Make the Watch store per Topic.** Replace `src/watch-store.ts` entirely:

```ts
import { compileWatch } from './watch.ts';
import type { WatchEntry, WatchInput } from '../shared/types.ts';

export const RECENT_DAYS = 3;

interface WatchRow { id: number; name: string; aliases: string }
interface RecentRow { id: number; title: string; raw: string | null; watch_hit: string | null }

/** One Topic's Watch list. */
export async function loadWatch(env: Env, topicId: number): Promise<WatchEntry[]> {
  const { results } = await env.DB.prepare(
    'SELECT id, name, aliases FROM watch_entries WHERE topic_id = ? ORDER BY position, id')
    .bind(topicId).all<WatchRow>();
  return results.map((r) => ({ id: r.id, name: r.name, aliases: r.aliases.split(',') }));
}

/** Statements that replace one Topic's whole list. `entries` must already be validated. */
export function watchStatements(env: Env, topicId: number, entries: readonly WatchInput[]): D1PreparedStatement[] {
  const insert = env.DB.prepare('INSERT INTO watch_entries (name, aliases, position, topic_id) VALUES (?, ?, ?, ?)');
  return [
    env.DB.prepare('DELETE FROM watch_entries WHERE topic_id = ?').bind(topicId),
    ...entries.map((e, i) => insert.bind(e.name, e.aliases.join(','), i, topicId)),
  ];
}

/** Re-checks a Topic's Articles from the last RECENT_DAYS days against `entries`; returns how many changed. */
export async function rematchRecent(env: Env, topicId: number, entries: readonly WatchInput[]): Promise<number> {
  const since = new Date(Date.now() - RECENT_DAYS * 864e5).toISOString();
  const { results } = await env.DB.prepare(
    'SELECT id, title, raw, watch_hit FROM items WHERE topic_id = ? AND fetched_at >= ?')
    .bind(topicId, since).all<RecentRow>();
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
`entriesFromKeywords` stays in `src/watch.ts` (the seeding below uses it).

- [ ] **Step 9: Write the failing test** `test/topics-store.test.ts`:

```ts
import { test, expect } from 'vitest';
import { ensureSeeded, loadTopics, nextSource, remainingSources, markCollected, resetCollected } from '../src/topics.ts';
import { makeEnv, present } from './helpers/env.ts';

test('the first load seeds Security and AI with their Sources, once', async () => {
  const env = makeEnv({ WATCH_KEYWORDS: 'php,nginx' });
  await ensureSeeded(env);
  await ensureSeeded(env);
  const topics = await loadTopics(env);
  expect(topics.map((t) => [t.name, t.scale])).toStrictEqual([['Security', 'severity'], ['AI', 'importance']]);
  const security = present(topics[0]);
  expect(security.sources.at(-1)).toMatchObject({ name: 'CISA KEV', kind: 'cisa' });
  expect(security.watch.map((w) => w.name)).toStrictEqual(['php', 'nginx']);
  expect(present(topics[1]).sources.map((s) => s.name)).toContain('OpenAI');
});

test('seeding gives existing Articles and Watch entries to Security', async () => {
  const env = makeEnv();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO items (url, title, source, fetched_at) VALUES ('https://a.test/1', 't', 's', 'x')"),
    env.DB.prepare("INSERT INTO watch_entries (name, aliases, position) VALUES ('Render', 'render.com', 0)"),
  ]);
  await ensureSeeded(env);
  const security = present((await loadTopics(env))[0]);
  expect(security.watch.map((w) => w.name)).toStrictEqual(['Render']);
  const row = await env.DB.prepare('SELECT topic_id FROM items').first<{ topic_id: number }>();
  expect(row?.topic_id).toBe(security.id);
});

test('nextSource walks the Sources in order and skips those collected today', async () => {
  const env = makeEnv();
  await ensureSeeded(env);
  const total = await remainingSources(env, '2026-12-11');
  const first = present(await nextSource(env, '2026-12-11'));
  expect(first.topic.name).toBe('Security');
  await markCollected(env, first.id, '2026-12-11', true);
  expect(await remainingSources(env, '2026-12-11')).toBe(total - 1);
  expect(present(await nextSource(env, '2026-12-11')).id).not.toBe(first.id);
  expect(present(await nextSource(env, '2026-12-12')).id).toBe(first.id);
  await resetCollected(env);
  expect(await remainingSources(env, '2026-12-11')).toBe(total);
});

test('a failed Source counts once per morning in fail_streak', async () => {
  const env = makeEnv();
  await ensureSeeded(env);
  const src = present(await nextSource(env, '2026-12-11'));
  await markCollected(env, src.id, '2026-12-11', false);
  await markCollected(env, src.id, '2026-12-11', false);
  await markCollected(env, src.id, '2026-12-12', false);
  const row = await env.DB.prepare('SELECT fail_streak FROM sources WHERE id = ?').bind(src.id).first<{ fail_streak: number }>();
  expect(row?.fail_streak).toBe(2);
  await markCollected(env, src.id, '2026-12-13', true);
  const ok = await env.DB.prepare('SELECT fail_streak FROM sources WHERE id = ?').bind(src.id).first<{ fail_streak: number }>();
  expect(ok?.fail_streak).toBe(0);
});
```

- [ ] **Step 10: Run it.** `npx vitest run test/topics-store.test.ts` → FAIL (module not found).

- [ ] **Step 11: Implement `src/topics.ts`:**

```ts
import { CISA_KEV_URL } from './feeds.ts';
import { entriesFromKeywords } from './watch.ts';
import { loadWatch, watchStatements } from './watch-store.ts';
import type { Scale, SourceInfo, TopicConfig, TopicSummary, WatchInput } from '../shared/types.ts';

interface Starter {
  slug: string;
  name: string;
  focus: string;
  scale: Scale;
  feeds: { name: string; url: string }[];
  cisa: boolean;
  watch: WatchInput[];
}

// The Topics a new install starts with. Feeds were checked to serve RSS on 2026-12-11.
// Anthropic's news page has no RSS feed, so it is not here; add one in the app if it gets one.
export const STARTER_TOPICS: Starter[] = [
  {
    slug: 'security', name: 'Security', scale: 'severity', cisa: true, watch: [],
    focus: 'Vulnerabilities, attacks and breaches that affect a small website owner.',
    feeds: [
      { name: 'The Hacker News', url: 'https://feeds.feedburner.com/TheHackersNews' },
      { name: 'BleepingComputer', url: 'https://www.bleepingcomputer.com/feed/' },
      { name: 'Krebs on Security', url: 'https://krebsonsecurity.com/feed/' },
      { name: 'SecurityWeek', url: 'https://www.securityweek.com/feed/' },
      { name: 'Dark Reading', url: 'https://www.darkreading.com/rss.xml' },
      { name: 'The Record', url: 'https://therecord.media/feed' },
      { name: 'Cloudflare Blog', url: 'https://blog.cloudflare.com/rss/' },
    ],
  },
  {
    slug: 'ai', name: 'AI', scale: 'importance', cisa: false,
    watch: [
      { name: 'Claude', aliases: ['claude', 'anthropic'] },
      { name: 'Workers AI', aliases: ['workers ai'] },
    ],
    focus: 'Practical AI news that changes my work: model, tool and API releases, pricing, and Cloudflare Workers AI. Skip funding news and hype.',
    feeds: [
      { name: 'OpenAI', url: 'https://openai.com/news/rss.xml' },
      { name: 'Cloudflare Blog (AI)', url: 'https://blog.cloudflare.com/tag/ai/rss/' },
      { name: 'Simon Willison', url: 'https://simonwillison.net/atom/everything/' },
      { name: 'Hugging Face', url: 'https://huggingface.co/blog/feed.xml' },
      { name: 'GitHub Blog (AI)', url: 'https://github.blog/ai-and-ml/feed/' },
      { name: 'TechCrunch AI', url: 'https://techcrunch.com/category/artificial-intelligence/feed/' },
    ],
  },
];

interface TopicRow { id: number; slug: string; name: string; focus: string; scale: string }

const toSummary = (r: TopicRow): TopicSummary => ({
  id: r.id, slug: r.slug, name: r.name, focus: r.focus, scale: r.scale === 'severity' ? 'severity' : 'importance',
});

/**
 * Creates the starter Topics the first time the `topics` table is empty. Articles and Watch entries that
 * existed before Topics (no topic_id) go to Security; Security's Watch list then falls back to WATCH_KEYWORDS.
 */
export async function ensureSeeded(env: Env): Promise<void> {
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM topics').first<{ n: number }>();
  if (row && row.n > 0) return;
  const insTopic = env.DB.prepare('INSERT OR IGNORE INTO topics (slug, name, focus, scale, position) VALUES (?, ?, ?, ?, ?)');
  const insSource = env.DB.prepare('INSERT INTO sources (topic_id, name, url, kind, position) VALUES (?, ?, ?, ?, ?)');
  for (const [position, t] of STARTER_TOPICS.entries()) {
    await insTopic.bind(t.slug, t.name, t.focus, t.scale, position).run();
    const topic = await env.DB.prepare('SELECT id FROM topics WHERE slug = ?').bind(t.slug).first<{ id: number }>();
    if (!topic) throw new Error(`could not seed topic ${t.slug}`);
    const sources = [
      ...t.feeds.map((f) => ({ ...f, kind: 'rss' })),
      ...(t.cisa ? [{ name: 'CISA KEV', url: CISA_KEV_URL, kind: 'cisa' }] : []),
    ];
    await env.DB.batch(sources.map((s, i) => insSource.bind(topic.id, s.name, s.url, s.kind, i)));
    let watch: readonly WatchInput[] = t.watch;
    if (t.slug === 'security') {
      await env.DB.batch([
        env.DB.prepare('UPDATE items SET topic_id = ? WHERE topic_id IS NULL').bind(topic.id),
        env.DB.prepare('UPDATE watch_entries SET topic_id = ? WHERE topic_id IS NULL').bind(topic.id),
      ]);
      if (!(await loadWatch(env, topic.id)).length) watch = entriesFromKeywords(env.WATCH_KEYWORDS);
      else watch = [];
    }
    if (watch.length) await env.DB.batch(watchStatements(env, topic.id, watch));
  }
}

/** Every Topic with its Sources and Watch list, in display order. */
export async function loadTopics(env: Env): Promise<TopicConfig[]> {
  await ensureSeeded(env);
  const [topics, sources, watch] = await Promise.all([
    env.DB.prepare('SELECT id, slug, name, focus, scale FROM topics ORDER BY position, id').all<TopicRow>(),
    env.DB.prepare('SELECT id, topic_id, name, url, kind, fail_streak FROM sources ORDER BY position, id')
      .all<SourceInfo & { topic_id: number }>(),
    env.DB.prepare('SELECT id, topic_id, name, aliases FROM watch_entries ORDER BY position, id')
      .all<{ id: number; topic_id: number; name: string; aliases: string }>(),
  ]);
  return topics.results.map((r) => ({
    ...toSummary(r),
    sources: sources.results.filter((s) => s.topic_id === r.id).map(({ topic_id: _t, ...s }) => s),
    watch: watch.results.filter((w) => w.topic_id === r.id)
      .map((w) => ({ id: w.id, name: w.name, aliases: w.aliases.split(',') })),
  }));
}

/** A Source that is due, with the Topic it feeds. */
export interface DueSource {
  id: number;
  name: string;
  url: string;
  kind: 'rss' | 'cisa';
  topic: TopicSummary;
}

interface DueRow {
  id: number; name: string; url: string; kind: string;
  topic_id: number; slug: string; topic_name: string; focus: string; scale: string;
}

/** The next Source not yet collected on `day`, in Topic then Source order. */
export async function nextSource(env: Env, day: string): Promise<DueSource | null> {
  const r = await env.DB.prepare(
    `SELECT s.id, s.name, s.url, s.kind, t.id AS topic_id, t.slug, t.name AS topic_name, t.focus, t.scale
     FROM sources s JOIN topics t ON t.id = s.topic_id
     WHERE s.collected_day IS NOT ? ORDER BY t.position, s.position, s.id LIMIT 1`).bind(day).first<DueRow>();
  if (!r) return null;
  return {
    id: r.id, name: r.name, url: r.url, kind: r.kind === 'cisa' ? 'cisa' : 'rss',
    topic: toSummary({ id: r.topic_id, slug: r.slug, name: r.topic_name, focus: r.focus, scale: r.scale }),
  };
}

export async function remainingSources(env: Env, day: string): Promise<number> {
  const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM sources WHERE collected_day IS NOT ?')
    .bind(day).first<{ n: number }>();
  return r?.n ?? 0;
}

/** Marks a Source as collected for `day`. A failure raises fail_streak once per day; a success resets it. */
export async function markCollected(env: Env, id: number, day: string, ok: boolean): Promise<void> {
  if (ok) {
    await env.DB.prepare('UPDATE sources SET collected_day = ?, fail_streak = 0, last_ok = ? WHERE id = ?')
      .bind(day, new Date().toISOString(), id).run();
    return;
  }
  await env.DB.prepare(
    `UPDATE sources SET collected_day = ?,
       fail_streak = CASE WHEN fail_day = ? THEN fail_streak ELSE fail_streak + 1 END, fail_day = ?
     WHERE id = ?`).bind(day, day, day, id).run();
}

/** Makes every Source due again (used by Refresh). */
export async function resetCollected(env: Env): Promise<void> {
  await env.DB.prepare('UPDATE sources SET collected_day = NULL').run();
}
```

- [ ] **Step 12: Update `test/watch-store.test.ts`** to the new signatures. Replace its body with tests that: create a Topic row (`INSERT INTO topics (slug, name, position) VALUES ('t','T',0)`), call `env.DB.batch(watchStatements(env, topicId, entries))`, assert `loadWatch(env, topicId)` returns the entries with their order, assert a second Topic's list is untouched, and assert `rematchRecent(env, topicId, entries)` only changes that Topic's Articles. Delete the old "seeds from WATCH_KEYWORDS" test (its behaviour moved to `ensureSeeded`, tested above).

- [ ] **Step 13: Run it all.** `npx tsc -p tsconfig.worker.json` will fail in `src/index.ts` until Task 6; use `npx vitest run test/topics-store.test.ts test/watch-store.test.ts test/dedupe.test.ts test/watch.test.ts` → PASS.

- [ ] **Step 14: Commit.**

```bash
git add -A
git commit -m "feat: store Topics, Sources and per-Topic Watch lists in D1"
```

---

### Task 4: Collect the next due Source

**Files:**
- Create: `src/collect.ts`, `test/helpers/feeds.ts`, `test/collect.test.ts`

**Interfaces:**
- Consumes: `nextSource`, `markCollected` (Task 3), `loadWatch` (Task 3), `canonicalUrl`, `titleKey` (Task 2), `FeedItem`, `parseFeed`, `parseKev`, `fetchText`, `fetchHead` (`src/feeds.ts`)
- Produces: `collectNext(env, day): Promise<CollectReport | null>` where `CollectReport = { source: string; topic: string; added: number; error: string | null }`

- [ ] **Step 1: Create `test/helpers/feeds.ts`:**

```ts
// Fake RSS feeds for tests: fetch answers from a url -> body map, anything else is a 404.
const realFetch = globalThis.fetch;

export function rss(items: [title: string, description: string, link: string][]): string {
  const now = new Date().toUTCString();
  return `<rss><channel>${items.map(([title, desc, link]) =>
    `<item><title>${title}</title><link>${link}</link><pubDate>${now}</pubDate>
     <description>${desc}</description></item>`).join('')}</channel></rss>`;
}

export function serveFeeds(feeds: Record<string, string>): void {
  globalThis.fetch = async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const body = feeds[url];
    return body === undefined ? new Response('not found', { status: 404 }) : new Response(body);
  };
}

export function restoreFetch(): void {
  globalThis.fetch = realFetch;
}
```

- [ ] **Step 2: Write the failing test** `test/collect.test.ts`:

```ts
import { test, expect, afterEach } from 'vitest';
import { collectNext } from '../src/collect.ts';
import { saveTopics } from '../src/topics.ts';
import { makeEnv, present } from './helpers/env.ts';
import { rss, serveFeeds, restoreFetch } from './helpers/feeds.ts';

afterEach(restoreFetch);
const DAY = '2026-12-11';

async function twoSourceTopic(env: Env): Promise<void> {
  await saveTopics(env, [{
    id: null, name: 'T', focus: '', watch: [{ name: 'Render', aliases: ['render.com'] }],
    sources: [{ name: 'A', url: 'https://a.test/feed' }, { name: 'B', url: 'https://b.test/feed' }],
  }]);
}

test('each tick collects the next Source and stores its Articles under the Topic', async () => {
  const env = makeEnv();
  await twoSourceTopic(env);
  serveFeeds({
    'https://a.test/feed': rss([['Outage hits deploys', 'Status at render.com is red', 'https://a.test/1']]),
    'https://b.test/feed': rss([['Other news', 'nothing', 'https://b.test/2']]),
  });
  expect(await collectNext(env, DAY)).toStrictEqual({ source: 'A', topic: 'T', added: 1, error: null });
  expect(await collectNext(env, DAY)).toMatchObject({ source: 'B', added: 1 });
  expect(await collectNext(env, DAY)).toBeNull();
  const { results } = await env.DB.prepare('SELECT url, watch_hit FROM items ORDER BY url').all();
  expect(results).toStrictEqual([
    { url: 'https://a.test/1', watch_hit: 'Render' },
    { url: 'https://b.test/2', watch_hit: null },
  ]);
});

test('the same story from two Sources is stored once and lists both Sources', async () => {
  const env = makeEnv();
  await twoSourceTopic(env);
  serveFeeds({
    'https://a.test/feed': rss([['F5 warns of zero-days', 'x', 'https://a.test/1']]),
    'https://b.test/feed': rss([['F5 warns of zero-days - B Daily', 'y', 'https://b.test/9?utm_source=x']]),
  });
  await collectNext(env, DAY);
  const second = present(await collectNext(env, DAY));
  expect(second.added).toBe(0);
  const { results } = await env.DB.prepare('SELECT url, source, also_in FROM items').all();
  expect(results).toStrictEqual([{ url: 'https://a.test/1', source: 'A', also_in: 'B' }]);
});

test('a Source that fails is reported, marked, and does not stop the next one', async () => {
  const env = makeEnv();
  await twoSourceTopic(env);
  serveFeeds({ 'https://b.test/feed': rss([['News', 'x', 'https://b.test/2']]) });
  const first = present(await collectNext(env, DAY));
  expect(first.source).toBe('A');
  expect(first.error).toMatch(/404/);
  expect(await collectNext(env, DAY)).toMatchObject({ source: 'B', added: 1, error: null });
  const row = await env.DB.prepare("SELECT fail_streak FROM sources WHERE name = 'A'").first<{ fail_streak: number }>();
  expect(row?.fail_streak).toBe(1);
});
```
(`saveTopics` is written in Task 7. For this task create a minimal version first: see Step 4.)

- [ ] **Step 3: Run it.** `npx vitest run test/collect.test.ts` → FAIL.

- [ ] **Step 4: Implement `src/collect.ts`:**

```ts
import { fetchHead, fetchText, parseFeed, parseKev, type FeedItem } from './feeds.ts';
import { canonicalUrl, titleKey } from './dedupe.ts';
import { markCollected, nextSource } from './topics.ts';
import { loadWatch } from './watch-store.ts';
import { compileWatch } from './watch.ts';
import { errorMessage } from '../shared/util.ts';

const WINDOW_DAYS = 3;
const MAX_PER_SOURCE = 30;

export interface CollectReport {
  source: string;
  topic: string;
  added: number;
  error: string | null;
}

interface KeyRow { id: number; title_key: string; source: string; also_in: string | null }

/**
 * Stores Articles under a Topic. A story already stored for the Topic under the same normalized title is
 * not stored again: the new Source is added to its `also_in` instead. Returns how many were new.
 */
async function storeItems(env: Env, topicId: number, items: FeedItem[]): Promise<number> {
  if (!items.length) return 0;
  const match = compileWatch(await loadWatch(env, topicId));
  const rows = items.map((it) => ({ ...it, url: canonicalUrl(it.url), key: titleKey(it.title) }));
  const keys = [...new Set(rows.map((r) => r.key))];
  const { results } = await env.DB.prepare(
    `SELECT id, title_key, source, also_in FROM items WHERE topic_id = ? AND title_key IN (${keys.map(() => '?').join(',')})`)
    .bind(topicId, ...keys).all<KeyRow>();
  const known = new Map(results.map((r) => [r.title_key, r]));
  const now = new Date().toISOString();
  const insert = env.DB.prepare(
    `INSERT OR IGNORE INTO items (url, title, source, published, fetched_at, raw, watch_hit, topic_id, title_key)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const setAlso = env.DB.prepare('UPDATE items SET also_in = ? WHERE id = ?');
  const statements: D1PreparedStatement[] = [];
  let added = 0;
  for (const r of rows) {
    const hit = known.get(r.key);
    if (hit) {
      const also = hit.also_in ? hit.also_in.split(',') : [];
      if (hit.source !== r.source && !also.includes(r.source)) {
        also.push(r.source);
        hit.also_in = also.join(',');
        statements.push(setAlso.bind(hit.also_in, hit.id));
      }
      continue;
    }
    known.set(r.key, { id: -1, title_key: r.key, source: r.source, also_in: null });
    statements.push(insert.bind(r.url, r.title, r.source, r.published, now, r.raw,
      match(`${r.title} ${r.raw}`), topicId, r.key));
    added++;
  }
  if (statements.length) await env.DB.batch(statements);
  return added;
}

/** Collects the next Source not yet collected on `day`. Returns null when every Source is done. */
export async function collectNext(env: Env, day: string): Promise<CollectReport | null> {
  const src = await nextSource(env, day);
  if (!src) return null;
  const since = new Date(Date.now() - WINDOW_DAYS * 864e5).toISOString();
  let added = 0;
  let error: string | null = null;
  try {
    const items = src.kind === 'cisa'
      ? parseKev(await fetchHead(src.url, 120_000), since)
      : parseFeed(await fetchText(src.url), src.name)
        .filter((it) => !it.published || it.published >= since)
        .slice(0, MAX_PER_SOURCE);
    added = await storeItems(env, src.topic.id, items);
    await markCollected(env, src.id, day, true);
  } catch (e) {
    error = errorMessage(e);
    console.log(error);
    await markCollected(env, src.id, day, false);
  }
  return { source: src.name, topic: src.topic.name, added, error };
}
```
Note: an in-batch duplicate (the same story twice in one feed) is skipped because the first occurrence is added to `known`. An empty `also_in` update for a row inserted in this same batch (`id: -1`) cannot happen because its `source` equals the new one for same-feed repeats; a later Source collects in a later tick.

- [ ] **Step 5: Add a first, small `saveTopics`** so this task's tests run; Task 7 completes validation and the API. In `src/topics.ts` add (imports `rematchRecent`, `TopicInput` type from `src/topic-config.ts`, created in Task 7 — for now define `TopicInput` in `src/topic-config.ts` as below and nothing else):

```ts
// src/topic-config.ts (first version; Task 7 adds validation)
import type { WatchInput } from '../shared/types.ts';
export interface TopicInput {
  id: number | null;
  name: string;
  focus: string;
  sources: { name: string; url: string }[];
  watch: WatchInput[];
}
```
```ts
// src/topics.ts additions
import { rematchRecent, watchStatements } from './watch-store.ts';
import type { TopicInput } from './topic-config.ts';

const slugify = (name: string): string =>
  name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'topic';

function uniqueSlug(name: string, taken: ReadonlySet<string>): string {
  const base = slugify(name);
  let slug = base;
  for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;
  return slug;
}

/**
 * Saves the owner's Topics as given: Topics not listed are deleted with their Sources, Watch entries and
 * Articles; listed ones are updated (a Source is matched by URL so its failure history survives); `id: null`
 * creates one. The built-in CISA Source is never removed. Returns how many recent Articles changed their
 * Watch match. Several D1 batches, not one transaction: acceptable for one owner.
 */
export async function saveTopics(env: Env, topics: readonly TopicInput[]): Promise<number> {
  await ensureSeeded(env);
  const { results: existing } = await env.DB.prepare('SELECT id, slug FROM topics').all<{ id: number; slug: string }>();
  const keep = new Set(topics.flatMap((t) => (t.id === null ? [] : [t.id])));
  const drop = existing.filter((r) => !keep.has(r.id));
  if (drop.length) {
    await env.DB.batch(drop.flatMap((r) => ['sources', 'watch_entries', 'items', 'brief_sections']
      .map((table) => env.DB.prepare(`DELETE FROM ${table} WHERE topic_id = ?`).bind(r.id))
      .concat(env.DB.prepare('DELETE FROM topics WHERE id = ?').bind(r.id))));
  }
  const slugs = new Set(existing.map((r) => r.slug));
  let rematched = 0;
  for (const [position, t] of topics.entries()) {
    const batch: D1PreparedStatement[] = [];
    let id = t.id !== null && existing.some((r) => r.id === t.id) ? t.id : null;
    if (id === null) {
      const slug = uniqueSlug(t.name, slugs);
      slugs.add(slug);
      const r = await env.DB.prepare('INSERT INTO topics (slug, name, focus, scale, position) VALUES (?, ?, ?, ?, ?)')
        .bind(slug, t.name, t.focus, 'importance', position).run();
      id = r.meta.last_row_id;
    } else {
      batch.push(env.DB.prepare('UPDATE topics SET name = ?, focus = ?, position = ? WHERE id = ?')
        .bind(t.name, t.focus, position, id));
    }
    const { results: have } = await env.DB.prepare('SELECT id, url, kind FROM sources WHERE topic_id = ?')
      .bind(id).all<{ id: number; url: string; kind: string }>();
    const wanted = new Set(t.sources.map((s) => s.url));
    const haveUrls = new Set(have.map((s) => s.url));
    for (const s of have) {
      if (s.kind === 'rss' && !wanted.has(s.url)) batch.push(env.DB.prepare('DELETE FROM sources WHERE id = ?').bind(s.id));
    }
    for (const [i, s] of t.sources.entries()) {
      batch.push(haveUrls.has(s.url)
        ? env.DB.prepare('UPDATE sources SET name = ?, position = ? WHERE topic_id = ? AND url = ?').bind(s.name, i, id, s.url)
        : env.DB.prepare('INSERT INTO sources (topic_id, name, url, kind, position) VALUES (?, ?, ?, ?, ?)')
          .bind(id, s.name, s.url, 'rss', i));
    }
    batch.push(...watchStatements(env, id, t.watch));
    await env.DB.batch(batch);
    rematched += await rematchRecent(env, id, t.watch);
  }
  return rematched;
}
```
(Add `loadWatch, watchStatements` imports already present; merge the import lines.)

- [ ] **Step 6: Run it.** `npx vitest run test/collect.test.ts test/topics-store.test.ts` → PASS.

- [ ] **Step 7: Commit.**

```bash
git add -A
git commit -m "feat: collect one due Source per tick, merging the same story from two Sources"
```

---

### Task 5: Topic-aware summaries and the per-Topic Brief

**Files:**
- Modify: `src/ai.ts`, `test/brief-ai.test.ts` (only where it asserts prompt wording or `cleanDigest`)
- Create: `src/summarize.ts`, `src/brief-build.ts`, `test/brief-build.test.ts`

**Interfaces:**
- Consumes: `loadTopics`, `ensureSeeded` (Task 3), `rankOf` (Task 3), `localDay` (Task 3)
- Produces (`src/ai.ts`): `TopicBrief`, `SECURITY_TOPIC`, `summarizeBatch(env, items, topic = SECURITY_TOPIC)`, `writeDigest(env, items, watchKeywords, topic = SECURITY_TOPIC)`, `Summary.severity: string`
- Produces (`src/summarize.ts`): `summarizePending(env): Promise<{ done: number; waiting: number }>`
- Produces (`src/brief-build.ts`): `buildDigest(env): Promise<{ day: string; count: number }>`

- [ ] **Step 1: Make `src/ai.ts` Topic-aware.** Add near the top:

```ts
import type { Scale } from '../shared/types.ts';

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
  severity: ['critical', 'high', 'medium', 'low', 'info'],
  importance: ['must-read', 'good-to-know', 'skip'],
};
const NEUTRAL_LABEL: Record<Scale, string> = { severity: 'info', importance: 'good-to-know' };
```
Change `Summary.severity` to `string` (keep the exported `Severity` type and `isSeverity` if other code or tests use them). Replace the `system` string in `summarizeBatch` with a call to a new function, and give `summarizeBatch` a third parameter:

```ts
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

export async function summarizeBatch(
  env: AiEnv, items: PendingArticle[], topic: TopicBrief = SECURITY_TOPIC,
): Promise<Summary[]> {
  const system = summaryPrompt(topic);
```
In the result mapping, replace the `isSeverity(sev) ? sev : 'info'` with `LABELS[topic.scale].includes(sev) ? sev : NEUTRAL_LABEL[topic.scale]`, and make `fallback(item)` take the topic's neutral label: `fallback(it, topic)` returning `severity: NEUTRAL_LABEL[topic.scale]`.

Change `cleanDigest(text, sources = LEGACY_SOURCES)` so the hard-coded publisher list becomes a default parameter: `const LEGACY_SOURCES = ['The Hacker News', 'BleepingComputer', 'Krebs on Security', 'SecurityWeek', 'Dark Reading', 'The Record', 'Cloudflare Blog', 'CISA KEV'];` and build the regex from the `sources` array with each name regex-escaped (copy the `escapeRegExp` approach from `src/watch.ts`; export it from there if you want to share it). Update `writeDigest` to the signature `writeDigest(env, items, watchKeywords, topic = SECURITY_TOPIC)`; its system prompt starts with:

```ts
`You write the "${topic.name}" part of a short morning brief for one person who reads it on a phone. ` +
`What matters to them: ${topic.focus} Their watch list: ${watchKeywords || 'none'}. ` +
```
followed by the existing `Format exactly:` text, changing the `ACT NOW` line to `ACT NOW: 0-4 bullet points of things they should do or check today (items marked WATCH or at the top level first). Write "Nothing urgent." if none.` Pass `[...new Set(items.map((i) => i.source))]` as `sources` to `cleanDigest`. In the no-AI fallback, `['critical','high']` becomes `rankOf(i.severity) <= 1`.

- [ ] **Step 2: Fix `test/brief-ai.test.ts`.** Run `npx vitest run test/brief-ai.test.ts`. Any test that fails because it asserted the old prompt wording should assert the Topic name and focus appear in the prompt instead (use `aiReplying(text, seen)` and inspect `seen[0].messages`). Add two tests: `summarizeBatch(env, items, { name: 'AI', focus: 'Tools I use.', scale: 'importance' })` returns `good-to-know` for an unknown label and keeps `must-read`; its prompt mentions `Tools I use.`.

- [ ] **Step 3: Implement `src/summarize.ts`:**

```ts
import { summarizeBatch } from './ai.ts';
import type { Scale } from '../shared/types.ts';

const AI_BATCH = 6;

interface PendingRow {
  id: number; title: string; raw: string | null;
  topic_id: number; topic_name: string; focus: string; scale: string;
}

/**
 * Summarizes up to SUMMARIES_PER_RUN pending Articles, one AI call per batch of one Topic's Articles.
 * `waiting` is how many are still pending afterwards (shown in the Brief's status line).
 */
export async function summarizePending(env: Env): Promise<{ done: number; waiting: number }> {
  const limit = Math.min(Number(env.SUMMARIES_PER_RUN || 18), 30);
  const { results } = await env.DB.prepare(
    `SELECT i.id, i.title, i.raw, t.id AS topic_id, t.name AS topic_name, t.focus, t.scale
     FROM items i JOIN topics t ON t.id = i.topic_id
     WHERE i.summary IS NULL ORDER BY (i.watch_hit IS NOT NULL) DESC, i.published DESC LIMIT ?`)
    .bind(limit).all<PendingRow>();
  const byTopic = new Map<number, PendingRow[]>();
  for (const r of results) byTopic.set(r.topic_id, [...(byTopic.get(r.topic_id) ?? []), r]);
  const update = env.DB.prepare('UPDATE items SET summary = ?, severity = ?, tags = ? WHERE id = ?');
  for (const rows of byTopic.values()) {
    const first = rows[0];
    if (!first) continue;
    const topic = { name: first.topic_name, focus: first.focus, scale: (first.scale === 'severity' ? 'severity' : 'importance') satisfies Scale };
    for (let i = 0; i < rows.length; i += AI_BATCH) {
      const batch = rows.slice(i, i + AI_BATCH);
      const out = await summarizeBatch(env, batch, topic);
      await env.DB.batch(batch.map((it, j) => {
        const s = out[j];
        if (!s) throw new Error('missing summary for article ' + it.id);
        return update.bind(s.summary, s.severity, s.tags, it.id);
      }));
    }
  }
  const left = await env.DB.prepare('SELECT COUNT(*) AS n FROM items WHERE summary IS NULL AND topic_id IS NOT NULL')
    .first<{ n: number }>();
  return { done: results.length, waiting: left?.n ?? 0 };
}
```

- [ ] **Step 4: Write the failing test** `test/brief-build.test.ts`:

```ts
import { test, expect, afterEach } from 'vitest';
import { buildDigest } from '../src/brief-build.ts';
import { collectNext } from '../src/collect.ts';
import { saveTopics } from '../src/topics.ts';
import { localDay } from '../src/day.ts';
import { aiReplying, makeEnv, present } from './helpers/env.ts';
import { serveFeeds, restoreFetch } from './helpers/feeds.ts';

afterEach(restoreFetch);

const BODY = 'ACT NOW:\nNothing urgent.\nWORTH KNOWING:\n- Something happened worth reading (#1)\n- And one more thing';

async function twoTopics(env: Env): Promise<{ x: number; y: number }> {
  await saveTopics(env, [
    { id: null, name: 'X', focus: 'x', sources: [{ name: 'SX', url: 'https://x.test/feed' }], watch: [] },
    { id: null, name: 'Y', focus: 'y', sources: [{ name: 'SY', url: 'https://y.test/feed' }], watch: [] },
  ]);
  const { results } = await env.DB.prepare('SELECT id FROM topics ORDER BY position').all<{ id: number }>();
  return { x: present(results[0]).id, y: present(results[1]).id };
}

function addItem(env: Env, topicId: number, title: string, label: string): D1PreparedStatement {
  return env.DB.prepare(
    `INSERT INTO items (url, title, source, published, fetched_at, summary, severity, topic_id)
     VALUES (?, ?, 'S', ?, ?, 'sum', ?, ?)`)
    .bind(`https://e.test/${title}`, title, new Date().toISOString(), new Date().toISOString(), label, topicId);
}

test('the Brief has one section per Topic, the Topic with the most important story first', async () => {
  const env = makeEnv({ AI: aiReplying(BODY) });
  const { x, y } = await twoTopics(env);
  await env.DB.batch([addItem(env, x, 'a', 'skip'), addItem(env, y, 'b', 'must-read')]);

  const r = await buildDigest(env);

  expect(r.count).toBe(2);
  const { results } = await env.DB.prepare(
    'SELECT topic_id, position, item_count FROM brief_sections WHERE day = ? ORDER BY position').bind(r.day).all();
  expect(results).toStrictEqual([
    { topic_id: y, position: 0, item_count: 1 },
    { topic_id: x, position: 1, item_count: 1 },
  ]);
  const digest = await env.DB.prepare('SELECT status FROM digests WHERE day = ?').bind(r.day).first<{ status: string | null }>();
  expect(digest?.status).toBeNull();
});

test('a Topic with no stories still gets a calm section, and failed Sources show in the status line', async () => {
  const env = makeEnv({ AI: aiReplying(BODY) });
  await twoTopics(env);
  serveFeeds({});                       // every feed answers 404
  await collectNext(env, localDay(env)); // Source SX fails
  const r = await buildDigest(env);
  const sections = await env.DB.prepare('SELECT body FROM brief_sections WHERE day = ?').bind(r.day).all<{ body: string }>();
  expect(sections.results).toHaveLength(2);
  expect(sections.results.every((s) => /Nothing urgent/.test(s.body))).toBe(true);
  const d = await env.DB.prepare('SELECT status FROM digests WHERE day = ?').bind(r.day).first<{ status: string }>();
  expect(d?.status).toBe('1 source failed: SX');
});

test('stories waiting for a summary are named in the status line', async () => {
  const env = makeEnv({ AI: aiReplying(BODY), SUMMARIES_PER_RUN: '1' });
  const { x } = await twoTopics(env);
  const now = new Date().toISOString();
  await env.DB.batch(['a', 'b', 'c'].map((t) => env.DB.prepare(
    "INSERT INTO items (url, title, source, published, fetched_at, topic_id) VALUES (?, ?, 'S', ?, ?, ?)")
    .bind(`https://e.test/${t}`, t, now, now, x)));
  const r = await buildDigest(env);
  const d = await env.DB.prepare('SELECT status FROM digests WHERE day = ?').bind(r.day).first<{ status: string }>();
  expect(d?.status).toMatch(/2 stories? still waiting for a summary/);
});
```
In the second test the failed Source is collected for `today`'s local day only if `DAY` equals `localDay(env)`; replace the literal `day` with `localDay(env)` imported from `../src/day.ts`, and assert `status` contains `1 source failed: SX`. (Written this way so the test does not depend on the calendar.)

- [ ] **Step 5: Run it.** `npx vitest run test/brief-build.test.ts` → FAIL.

- [ ] **Step 6: Implement `src/brief-build.ts`:**

```ts
import { writeDigest, type BriefArticle } from './ai.ts';
import { summarizePending } from './summarize.ts';
import { loadTopics } from './topics.ts';
import { localDay } from './day.ts';
import { rankOf } from '../shared/rank.ts';

const KEEP_DAYS = 30;
const EMPTY_BODY = 'ACT NOW:\nNothing urgent.\nWORTH KNOWING:\n- No new stories in the last 24 hours.';

interface BriefRow extends BriefArticle { url: string }

const itemRank = (r: BriefRow): number => (r.watch_hit ? -1 : rankOf(r.severity));

/** Summarizes what is pending, then writes today's Brief: one section per Topic, most important Topic first. */
export async function buildDigest(env: Env): Promise<{ day: string; count: number }> {
  const { waiting } = await summarizePending(env);
  const day = localDay(env);
  const since = new Date(Date.now() - 30 * 3600e3).toISOString();
  const topics = await loadTopics(env);
  const built = [];
  for (const topic of topics) {
    const { results } = await env.DB.prepare(
      `SELECT id, url, title, source, summary, severity, watch_hit FROM items
       WHERE topic_id = ? AND summary IS NOT NULL AND COALESCE(published, fetched_at) >= ?`)
      .bind(topic.id, since).all<BriefRow>();
    results.sort((a, b) => itemRank(a) - itemRank(b));
    const body = results.length
      ? await writeDigest(env, results, topic.watch.map((w) => w.name).join(', '), topic)
      : EMPTY_BODY;
    built.push({ topic, body, count: results.length, best: results.length ? itemRank(results[0] as BriefRow) : 99 });
  }
  built.sort((a, b) => a.best - b.best);
  const count = built.reduce((n, b) => n + b.count, 0);

  const failed = await env.DB.prepare('SELECT name FROM sources WHERE collected_day = ? AND fail_day = ? ORDER BY id')
    .bind(day, day).all<{ name: string }>();
  const parts: string[] = [];
  if (failed.results.length) {
    parts.push(`${failed.results.length} source${failed.results.length === 1 ? '' : 's'} failed: ${failed.results.map((f) => f.name).join(', ')}`);
  }
  if (waiting) parts.push(`${waiting} stor${waiting === 1 ? 'y' : 'ies'} still waiting for a summary`);

  const oldDay = localDay(env, Date.now() - KEEP_DAYS * 864e5);
  const insertSection = env.DB.prepare(
    'INSERT INTO brief_sections (day, topic_id, position, body, item_count) VALUES (?, ?, ?, ?, ?)');
  await env.DB.batch([
    env.DB.prepare('DELETE FROM brief_sections WHERE day = ?').bind(day),
    ...built.map((b, i) => insertSection.bind(day, b.topic.id, i, b.body, b.count)),
    env.DB.prepare(
      `INSERT INTO digests (day, body, item_count, created_at, status) VALUES (?, '', ?, ?, ?)
       ON CONFLICT(day) DO UPDATE SET body = excluded.body, item_count = excluded.item_count,
       created_at = excluded.created_at, status = excluded.status`)
      .bind(day, count, new Date().toISOString(), parts.length ? parts.join('; ') : null),
    env.DB.prepare('DELETE FROM items WHERE fetched_at < ?')
      .bind(new Date(Date.now() - KEEP_DAYS * 864e5).toISOString()),
    env.DB.prepare('DELETE FROM digests WHERE day < ?').bind(oldDay),
    env.DB.prepare('DELETE FROM brief_sections WHERE day < ?').bind(oldDay),
  ]);
  return { day, count };
}
```

- [ ] **Step 7: Run it.** `npx vitest run test/brief-build.test.ts test/brief-ai.test.ts` → PASS.

- [ ] **Step 8: Commit.**

```bash
git add -A
git commit -m "feat: summarize and write the Brief per Topic"
```

---

### Task 6: Pipeline step, API and schedule

**Files:**
- Modify: `src/index.ts`, `src/env.d.ts`, `wrangler.jsonc`, `test/worker.test.ts`, `test/brief-pipeline.test.ts`, `test/watch-pipeline.test.ts`, `test/watch-api.test.ts`
- Delete: `src/sources.ts`

**Interfaces:**
- Consumes: everything from Tasks 2–5.
- Produces: `runStep(env, phase: Phase, reset = false): Promise<StepReport>`; HTTP `GET /api/digest`, `GET /api/items`, `POST /api/run?phase=collect|digest[&reset=1]`; Topic routes arrive in Task 7.

- [ ] **Step 1: Rewrite the tests that name the old pipeline.** In `test/worker.test.ts`, `test/brief-pipeline.test.ts` and `test/watch-pipeline.test.ts`:
  - replace `runStep(env, DIGEST_STEP)` with `runStep(env, 'digest')` and `runStep(env, 0)` with `runStep(env, 'collect')`; delete imports of `src/sources.ts`;
  - delete every Telegram test (`telegramText`, `digestObj`): Telegram is out of the MVP;
  - for a `/api/run` test use `/api/run?phase=digest`;
  - in `test/watch-pipeline.test.ts` seed a Topic with `saveTopics(env, [{ id: null, name: 'T', focus: '', sources: [{ name: 'S', url: 'https://ex.test/feed' }], watch: [{ name: 'Render', aliases: ['render.com', 'render hosting'] }] }])` and serve the feed with `serveFeeds` from `test/helpers/feeds.ts` instead of the local `rss`/fetch stub; `/api/digest` reports `watch: ['Render']`;
  - delete `test/watch-api.test.ts` (its replacement is `test/topics-api.test.ts` in Task 7).
Add to `test/worker.test.ts`:

```ts
test('/api/run?phase=collect reports what is left, and reset starts the day again', async () => {
  const env = makeEnv();
  await saveTopics(env, [{ id: null, name: 'T', focus: '', watch: [],
    sources: [{ name: 'A', url: 'https://a.test/feed' }, { name: 'B', url: 'https://b.test/feed' }] }]);
  serveFeeds({ 'https://a.test/feed': rss([]), 'https://b.test/feed': rss([]) });
  expect(await runStep(env, 'collect')).toMatchObject({ phase: 'collect', source: 'A', remaining: 1 });
  expect(await runStep(env, 'collect')).toMatchObject({ source: 'B', remaining: 0 });
  expect((await runStep(env, 'collect')).source).toBeUndefined();
  expect(await runStep(env, 'collect', true)).toMatchObject({ source: 'A', remaining: 1 });
});

test('/api/run rejects a bad phase and a missing token', async () => {
  const ok = await exports.default.fetch(new Request('http://x/api/run?phase=nope', {
    method: 'POST', headers: { authorization: 'Bearer secret' } }));
  expect(ok.status).toBe(400);
  const denied = await exports.default.fetch(new Request('http://x/api/run?phase=collect', { method: 'POST' }));
  expect(denied.status).toBe(401);
});
```
(`exports.default.fetch` uses the real bindings; `ADMIN_TOKEN` there comes from `wrangler.test.jsonc` / `.dev.vars` handling already used by the existing `/api/run` test — copy its approach for the token.)

- [ ] **Step 2: Run them.** `npx vitest run test/worker.test.ts` → FAIL (old `runStep`).

- [ ] **Step 3: Replace `src/index.ts`** with:

```ts
import { collectNext } from './collect.ts';
import { summarizePending } from './summarize.ts';
import { buildDigest } from './brief-build.ts';
import { loadTopics, remainingSources, resetCollected, ensureSeeded } from './topics.ts';
import { localDay } from './day.ts';
import { errorMessage } from '../shared/util.ts';
import type {
  ApiError, Article, Brief, BriefSectionData, DigestReply, ItemsReply, Phase, RunReply, StepReport,
} from '../shared/types.ts';

// Free plan: 10 ms CPU per run. Network waiting does not count, so one tick = one Source.
const ARTICLE_COLUMNS: Record<keyof Article, true> = {
  id: true, url: true, title: true, source: true, published: true, summary: true,
  severity: true, tags: true, watch_hit: true, topic_id: true, also_in: true,
};
const ARTICLE_SELECT = Object.keys(ARTICLE_COLUMNS).join(', ');

type Reply = DigestReply | ItemsReply | RunReply | ApiError;

const json = (data: Reply, status = 200): Response =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

/** Runs one pipeline step: collect the next due Source (and summarize), or write the Brief. */
export async function runStep(env: Env, phase: Phase, reset = false): Promise<StepReport> {
  if (phase === 'digest') {
    const d = await buildDigest(env);
    return { phase, day: d.day, count: d.count, remaining: 0 };
  }
  await ensureSeeded(env);
  if (reset) await resetCollected(env);
  const day = localDay(env);
  const got = await collectNext(env, day);
  const { done } = await summarizePending(env);
  return {
    phase, source: got?.source, topic: got?.topic, added: got?.added ?? 0,
    error: got?.error ?? null, summarized: done, remaining: await remainingSources(env, day),
  };
}

// ---- HTTP API ---------------------------------------------------------------

function authorized(req: Request, env: Env): boolean {
  const h = req.headers.get('authorization') || '';
  return !!env.ADMIN_TOKEN && h === `Bearer ${env.ADMIN_TOKEN}`;
}

interface SectionRow {
  body: string; item_count: number; id: number; slug: string; name: string; focus: string; scale: string;
}

async function sectionsFor(env: Env, brief: Brief): Promise<BriefSectionData[]> {
  const { results } = await env.DB.prepare(
    `SELECT s.body, s.item_count, t.id, t.slug, t.name, t.focus, t.scale
     FROM brief_sections s JOIN topics t ON t.id = s.topic_id WHERE s.day = ? ORDER BY s.position`)
    .bind(brief.day).all<SectionRow>();
  if (results.length) {
    return results.map((r) => ({
      body: r.body, item_count: r.item_count,
      topic: { id: r.id, slug: r.slug, name: r.name, focus: r.focus, scale: r.scale === 'severity' ? 'severity' : 'importance' },
    }));
  }
  // A Brief from before Topics: one body, shown as Security.
  const sec = (await loadTopics(env)).find((t) => t.slug === 'security');
  return sec && brief.body ? [{ body: brief.body, item_count: brief.item_count, topic: sec }] : [];
}

async function api(req: Request, env: Env, url: URL): Promise<Response> {
  const p = url.pathname;

  if (p === '/api/digest') {
    const day = url.searchParams.get('day');
    const row = day
      ? await env.DB.prepare('SELECT * FROM digests WHERE day = ?').bind(day).first<Brief>()
      : await env.DB.prepare('SELECT * FROM digests ORDER BY day DESC LIMIT 1').first<Brief>();
    const { results: days } = await env.DB.prepare(
      'SELECT day, item_count FROM digests ORDER BY day DESC LIMIT 30').all<DigestReply['days'][number]>();
    const topics = await loadTopics(env);
    return json({
      digest: row,
      sections: row ? await sectionsFor(env, row) : [],
      days,
      watch: [...new Set(topics.flatMap((t) => t.watch.map((w) => w.name)))],
    });
  }

  if (p === '/api/items') {
    const day = url.searchParams.get('day');
    let from: string;
    let to: string;
    if (day && /^\d{4}-\d{2}-\d{2}$/.test(day)) {
      // Items in the 30h window before that day's brief, same as the digest.
      const off = Number(env.TZ_OFFSET_HOURS || 0) * 3600e3;
      to = new Date(Date.parse(day + 'T23:59:59Z') - off).toISOString();
      from = new Date(Date.parse(day + 'T00:00:00Z') - off - 30 * 3600e3).toISOString();
    } else {
      to = new Date(Date.now() + 3600e3).toISOString();
      from = new Date(Date.now() - 48 * 3600e3).toISOString();
    }
    const { results } = await env.DB.prepare(
      `SELECT ${ARTICLE_SELECT} FROM items
       WHERE COALESCE(published, fetched_at) BETWEEN ? AND ?
       ORDER BY COALESCE(published, fetched_at) DESC LIMIT 200`).bind(from, to).all<Article>();
    return json({ items: results });
  }

  if (p === '/api/run' && req.method === 'POST') {
    if (!authorized(req, env)) return json({ error: 'unauthorized' }, 401);
    const phase = url.searchParams.get('phase');
    if (phase !== 'collect' && phase !== 'digest') return json({ error: 'bad phase' }, 400);
    return json(await runStep(env, phase, phase === 'collect' && url.searchParams.get('reset') === '1'));
  }

  return json({ error: 'not found' }, 404);
}

export default {
  async fetch(req, env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) {
      try { return await api(req, env, url); } catch (e) {
        console.log(e instanceof Error ? e.stack : e);
        return json({ error: errorMessage(e) }, 500);
      }
    }
    return env.ASSETS ? env.ASSETS.fetch(req) : json({ error: 'not found' }, 404);
  },

  // Cron (UTC):  "*/2 22 * * *" -> collect the next due Source (30 ticks; spare ticks catch up summaries)
  //              "0 23 * * *"   -> write the morning Brief
  async scheduled(event, env): Promise<void> {
    await runStep(env, event.cron === '0 23 * * *' ? 'digest' : 'collect');
  },
} satisfies ExportedHandler<Env>;
```
`isRecord` is not imported here because `/api/topics` arrives in Task 7.

- [ ] **Step 4: Remove Telegram and old sources.** `git rm src/sources.ts`. In `src/env.d.ts` delete `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` and the comment sentence about them. In `wrangler.jsonc` change the first cron to `"*/2 22 * * *"` and delete the `APP_URL` var and its comment (only Telegram used it); run `npm run types`. Remove the now-unused `FEEDS` constant from `src/feeds.ts` (keep `CISA_KEV_URL`; the starter feeds live in `src/topics.ts`). Remove `citationsToUrls`-only imports that became unused; keep `citationsToUrls` itself (the PWA's Share uses it).

- [ ] **Step 5: Run everything.** `npx tsc -p tsconfig.worker.json && npx tsc -p tsconfig.test.json && npm test` → PASS.

- [ ] **Step 6: Commit.**

```bash
git add -A
git commit -m "feat: run the pipeline by phase with state-driven collection ticks"
```

---

### Task 7: Topic editing API

**Files:**
- Modify: `src/topic-config.ts`, `src/index.ts`
- Create: `test/topic-config.test.ts`, `test/topics-api.test.ts`

**Interfaces:**
- Consumes: `saveTopics`, `loadTopics` (Tasks 3–4), `validateEntries` (`src/watch.ts`)
- Produces: `validateTopics(input: unknown, maxTopics: number): ValidatedTopics`, `GET /api/topics`, `PUT /api/topics`

- [ ] **Step 1: Write the failing tests** `test/topic-config.test.ts`:

```ts
import { test, expect } from 'vitest';
import { validateTopics } from '../src/topic-config.ts';

const topic = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: null, name: 'AI', focus: 'Tools I use', sources: [{ name: 'OpenAI', url: 'https://openai.com/news/rss.xml' }],
  watch: [{ name: 'Claude', aliases: 'claude, anthropic' }], ...over,
});

test('a valid Topic is cleaned and accepted', () => {
  const r = validateTopics([topic({ name: '  AI  ' })], 5);
  expect(r).toMatchObject({ ok: true });
  if (r.ok) expect(r.topics[0]).toMatchObject({
    name: 'AI', watch: [{ name: 'Claude', aliases: ['claude', 'anthropic'] }],
  });
});

test('a Source name defaults to its host', () => {
  const r = validateTopics([topic({ sources: [{ name: '', url: 'https://blog.example.com/feed' }] })], 5);
  if (!r.ok) throw new Error(r.error);
  expect(r.topics[0]?.sources[0]?.name).toBe('blog.example.com');
});

test.each([
  ['no topics', [], /at least one topic/],
  ['too many topics', [topic(), topic({ name: 'B' })], /at most 1 topics/],
  ['empty name', [topic({ name: ' ' })], /name/],
  ['duplicate name', [topic(), topic()], /duplicate topic/],
  ['not a web address', [topic({ sources: [{ name: 'x', url: 'ftp://x.test/f' }] })], /web address/],
  ['a new Topic with no Source', [topic({ sources: [] })], /at least one feed/],
  ['a long focus', [topic({ focus: 'x'.repeat(201) })], /focus/],
])('rejects %s', (_label, input, message) => {
  const r = validateTopics(input, input.length > 1 ? 1 : 5);
  expect(r.ok).toBe(false);
  if (!r.ok) expect(r.error).toMatch(message);
});

test('an existing Topic may have no feeds (its built-in Source stays)', () => {
  expect(validateTopics([topic({ id: 3, sources: [] })], 5).ok).toBe(true);
});
```

`test/topics-api.test.ts`:

```ts
import { test, expect } from 'vitest';
import { exports } from 'cloudflare:workers';
import type { TopicsReply, TopicsSaveReply } from '../shared/types.ts';
import { present } from './helpers/env.ts';

const AUTH = { authorization: 'Bearer secret', 'content-type': 'application/json' };
const put = (body: unknown, headers: Record<string, string> = AUTH): Promise<Response> =>
  exports.default.fetch(new Request('http://x/api/topics', { method: 'PUT', headers, body: JSON.stringify(body) }));

test('GET lists the starter Topics with their Sources', async () => {
  const res = await exports.default.fetch(new Request('http://x/api/topics'));
  const j = (await res.json()) as TopicsReply;
  expect(j.topics.map((t) => t.name)).toStrictEqual(['Security', 'AI']);
  expect(j.max_topics).toBe(5);
});

test('PUT needs the admin token', async () => {
  expect((await put({ topics: [] }, { 'content-type': 'application/json' })).status).toBe(401);
});

test('PUT creates a Topic and keeps the built-in CISA Source', async () => {
  const { topics } = (await (await exports.default.fetch(new Request('http://x/api/topics'))).json()) as TopicsReply;
  const security = present(topics[0]);
  const draft = (t: typeof security) => ({
    id: t.id, name: t.name, focus: t.focus,
    sources: t.sources.filter((s) => s.kind === 'rss').map((s) => ({ name: s.name, url: s.url })),
    watch: t.watch.map((w) => ({ name: w.name, aliases: w.aliases })),
  });
  const res = await put({ topics: [draft(security), { id: null, name: 'Cooking', focus: 'Recipes',
    sources: [{ name: 'Blog', url: 'https://cook.test/feed' }], watch: [] }] });
  expect(res.status).toBe(200);
  const saved = (await res.json()) as TopicsSaveReply;
  expect(saved.topics.map((t) => t.name)).toStrictEqual(['Security', 'Cooking']);
  expect(present(saved.topics[0]).sources.some((s) => s.kind === 'cisa')).toBe(true);
  expect(present(saved.topics[1]).scale).toBe('importance');
});

test('PUT with a bad Source returns 400 and changes nothing', async () => {
  const res = await put({ topics: [{ id: null, name: 'X', focus: '', sources: [{ name: 'a', url: 'nope' }], watch: [] }] });
  expect(res.status).toBe(400);
  const j = (await (await exports.default.fetch(new Request('http://x/api/topics'))).json()) as TopicsReply;
  expect(j.topics.map((t) => t.name)).toStrictEqual(['Security', 'AI']);
});
```
(Use the same token mechanism the existing API tests use; if `exports.default` has no `ADMIN_TOKEN`, set it the way `test/worker.test.ts` does for `/api/run`.)

- [ ] **Step 2: Run them.** `npx vitest run test/topic-config.test.ts test/topics-api.test.ts` → FAIL.

- [ ] **Step 3: Complete `src/topic-config.ts`** (keep the `TopicInput` interface from Task 4):

```ts
import { isRecord } from '../shared/util.ts';
import { validateEntries } from './watch.ts';
import type { WatchInput } from '../shared/types.ts';

export const MAX_SOURCES = 12;
const MAX_NAME = 40;
const MAX_FOCUS = 200;

export interface TopicInput {
  id: number | null;
  name: string;
  focus: string;
  sources: { name: string; url: string }[];
  watch: WatchInput[];
}

export type ValidatedTopics = { ok: true; topics: TopicInput[] } | { ok: false; error: string };

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });
const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** Checks the owner's Topic edits and returns them cleaned. Feed URLs are checked for shape, not fetched. */
export function validateTopics(input: unknown, maxTopics: number): ValidatedTopics {
  if (!Array.isArray(input) || input.length === 0) return fail('add at least one topic');
  if (input.length > maxTopics) return fail(`at most ${maxTopics} topics`);
  const names = new Set<string>();
  const topics: TopicInput[] = [];
  for (const raw of input as unknown[]) {
    const t: Record<string, unknown> = isRecord(raw) ? raw : {};
    const name = text(t.name);
    if (name.length < 1 || name.length > MAX_NAME) return fail(`each topic needs a name of 1-${MAX_NAME} characters`);
    if (names.has(name.toLowerCase())) return fail(`duplicate topic: ${name}`);
    names.add(name.toLowerCase());
    const focus = text(t.focus);
    if (focus.length > MAX_FOCUS) return fail(`a topic's focus can be at most ${MAX_FOCUS} characters`);
    const id = typeof t.id === 'number' && Number.isInteger(t.id) ? t.id : null;

    const rawSources: unknown[] = Array.isArray(t.sources) ? t.sources : [];
    if (rawSources.length > MAX_SOURCES) return fail(`at most ${MAX_SOURCES} feeds per topic`);
    const seen = new Set<string>();
    const sources: TopicInput['sources'] = [];
    for (const s of rawSources) {
      const rec: Record<string, unknown> = isRecord(s) ? s : {};
      const address = text(rec.url);
      let host: string;
      try {
        const u = new URL(address);
        if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('protocol');
        host = u.hostname;
      } catch { return fail(`not a web address: ${address || '(empty)'}`); }
      const sourceName = text(rec.name) || host;
      if (sourceName.length > MAX_NAME || sourceName.includes(',')) {
        return fail(`feed names must be 1-${MAX_NAME} characters without commas`);
      }
      if (seen.has(address)) continue;
      seen.add(address);
      sources.push({ name: sourceName, url: address });
    }
    if (id === null && sources.length === 0) return fail(`topic ${name} needs at least one feed`);

    let watch: WatchInput[] = [];
    if (Array.isArray(t.watch) && t.watch.length) {
      const checked = validateEntries(t.watch);
      if (!checked.ok) return fail(checked.error);
      watch = checked.entries;
    }
    topics.push({ id, name, focus, sources, watch });
  }
  return { ok: true, topics };
}
```

- [ ] **Step 4: Add the routes** in `src/index.ts` `api()` before the `/api/run` branch (and import `isRecord` from `../shared/util.ts`, `saveTopics` and `loadTopics` from `./topics.ts`, `validateTopics` from `./topic-config.ts`; add `TopicsReply | TopicsSaveReply` to the `Reply` union):

```ts
  if (p === '/api/topics') {
    const max = Number(env.MAX_TOPICS || 5);
    if (req.method === 'GET') return json({ topics: await loadTopics(env), max_topics: max });
    if (req.method === 'PUT') {
      if (!authorized(req, env)) return json({ error: 'unauthorized' }, 401);
      let body: unknown;
      try { body = await req.json(); } catch { return json({ error: 'invalid JSON' }, 400); }
      const checked = validateTopics(isRecord(body) ? body.topics : undefined, max);
      if (!checked.ok) return json({ error: checked.error }, 400);
      const rematched = await saveTopics(env, checked.topics);
      return json({ topics: await loadTopics(env), max_topics: max, rematched });
    }
    return json({ error: 'method not allowed' }, 405);
  }
```

- [ ] **Step 5: Run everything.** `npx tsc -p tsconfig.worker.json && npx tsc -p tsconfig.test.json && npm test` → PASS.

- [ ] **Step 6: Commit.**

```bash
git add -A
git commit -m "feat: add the Topic editing API"
```

---

### Task 8: Docs, changelog and a local run

**Files:**
- Modify: `CHANGELOG.md`, `README.md`, `CLAUDE.md`

- [ ] **Step 1: CHANGELOG.** Under **Unreleased**, add:

```markdown
### Added

- **Topics.** The Brief has one section per Topic, starting with Security and AI. A Topic has its own
  Sources (RSS or Atom feed URLs you paste), its own Watch list, and a one-line focus that tells the AI what
  matters to you. Topics are saved with `GET /api/topics` and `PUT /api/topics` (admin token).
- **Importance for non-security Topics.** Articles in Topics other than Security are rated must-read,
  good-to-know or skip.
- **Honest Brief status.** When a Source fails or Summaries are still waiting, the Brief says so.
- The same story from two Sources is shown once, with the other Sources listed.

### Changed

- **Deployers must act:** on an existing database run `npm run db:migrate` once, then `npm run db:init`.
  Your Watch list and old Articles move to the Security Topic; older Briefs are shown as Security.
- The Morning run collects the next Source not yet collected today, on a tick every 2 minutes
  (`*/2 22 * * *`), instead of one fixed Source per tick. Briefs and Articles are kept 30 days.
- `/api/run` takes `?phase=collect` (repeat until `remaining` is 0) or `?phase=digest`;
  `/api/watch` is replaced by `/api/topics`.

### Removed

- Telegram delivery and the `TELEGRAM_*` and `APP_URL` settings. The Watch list is no longer read from
  `WATCH_KEYWORDS` once Topics exist (it only seeds Security on first run).
```

- [ ] **Step 2: README.** Update the diagram and prose: the cron is `*/2 22 * * *` (collect) and `0 23 * * *` (Brief); describe Topics; replace the Telegram section with a one-line "Telegram was removed in this version"; document `npm run db:migrate` for upgrades; remove `APP_URL` and `TELEGRAM_*` from the vars table.
- [ ] **Step 3: CLAUDE.md.** In the `src/` bullet replace "`feeds.ts` (sources + parsing)" with "`feeds.ts` (RSS parsing), `topics.ts` (Topics, Sources, seeding), `collect.ts` (collect one due Source), `summarize.ts`, `brief-build.ts`", and remove "`watch*.ts` (Watch list)" wording that no longer holds ("`watch*.ts` (Watch lists per Topic)").
- [ ] **Step 4: Local run.** `npm run db:init:local && npm run dev`, then in another shell:

```bash
curl -s localhost:8787/api/topics | head -c 600
```
Expected: JSON with `Security` and `AI` Topics and their Sources.

- [ ] **Step 5: Final verification and commit.**

```bash
npx tsc -p tsconfig.worker.json && npx tsc -p tsconfig.test.json && npm test
git add -A
git commit -m "docs: changelog, README and CLAUDE.md for Topics"
```

---

## Self-review against the spec

- Topics and Sources in D1, limits, validation: Tasks 3, 4, 7 (`MAX_TOPICS`, `MAX_SOURCES`; a URL is checked for shape on save, not fetched — the spec said "fetched and parsed once"; the first collection tick reports a bad feed and Settings flags it after 3 mornings. This is a deliberate simplification to keep the save under the free-plan subrequest limit.)
- Starter Sources: Task 3. Ranking per Topic: Task 5. Duplicates: Tasks 2, 4. One Brief with sections, status line, 30-day cleanup: Task 5. State-driven 2-minute ticks: Tasks 3, 6. Access and Telegram removal: Task 6. Migration: Tasks 3, 8. ADRs and glossary: Task 1.
- Archive of past Briefs: the API returns 30 days (Task 6); the screen is in Plan B.
- Flagging a Source after 3 failed mornings: data in `fail_streak` (Task 3), shown by Plan B.
