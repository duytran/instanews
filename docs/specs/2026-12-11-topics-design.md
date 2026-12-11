# Topics: a configurable multi-topic Brief

Status: approved by the owner on 2026-12-11; open questions settled with the defaults below.

## Why this exists

InstaNews was built from a one-line idea without a design step. This spec comes from a grilling
session with the owner and replaces "a security-only app with hard-coded Sources" with "a personal
morning Brief made of Topics the owner configures". The MVP has two Topics, **Security** and **AI**.
A third Topic must need no code change.

## Goals and non-goals

Goals
- One person, one phone, a 1–2 minute read at about 06:00 (UTC+7) that answers "do I need to do
  anything today?".
- A **Topic** (name, Sources, keywords) is the unit of configuration, edited in the PWA.
- Stay on the Cloudflare free plan (ADR 0002) and read feeds only (ADR 0001).

Non-goals (MVP)
- Other users, accounts, sharing.
- Google News queries. They are RSS URLs, so pasting one works later, but nothing is built or promised.
- Telegram delivery (code stays easy to re-add as a delivery option).
- Final visual design. The owner will pick a taste later; the MVP UI is plain, text-first and calm.
- Per-Topic schedules.

## Terms (added to GLOSSARY.md)

- **Topic**: a subject the owner follows. Has a name, Sources, and keywords.
- **Source**: unchanged, but now belongs to one Topic and is an RSS/Atom feed the owner pasted (CISA is
  a built-in Source of the Security Topic).
- **Watch list** becomes **Keywords**, per Topic. A **Watch match** is an Article that names one of
  its Topic's keywords. (Rename only if the owner agrees; otherwise keep "Watch list" per Topic.)
- **Importance**: how much an Article matters for its Topic: `must-read`, `good-to-know`, `skip`.
  Security displays it as the existing **Severity** labels (critical/high/medium/low/info), mapped
  from the same scale.
- **Brief**: now one per local day, with one section per Topic. Act now appears inside a Topic
  section only when that Topic has something urgent.

## Behaviour

### Topics and Sources
- Topics are stored in D1 and edited in a Settings screen, separate from the reading screen.
- Adding a Topic = name, one or more RSS/Atom URLs, keywords with aliases (as today's Watch list), and
  an optional one-line "what matters to me" sentence the AI uses to rank.
- Limits (settings, not constants): max Topics, max Sources per Topic, max Articles summarized per
  run. MVP runs 2 Topics.
- On save, each pasted URL is checked once (fetches and parses as RSS/Atom); a bad URL is rejected
  with a message.
- Starter Sources (verified to serve RSS on 2026-12-11):
  - Security: The Hacker News, BleepingComputer, Krebs on Security, SecurityWeek, Dark Reading,
    The Record, Cloudflare Blog (the current set), plus CISA KEV.
  - AI: OpenAI news, Cloudflare Blog AI tag, Simon Willison, Hugging Face blog, GitHub Blog AI & ML,
    TechCrunch AI. **Anthropic's news page has no RSS** (404): it is not included until it has a feed
    or the owner pastes one. The owner can edit all of these.

### Ranking
- One Importance scale for all Topics. The AI receives the Topic's name, its "what matters to me"
  sentence and its keywords. A keyword match is shown first and flagged, as today.
- AI Topic default stance: practical news that changes the owner's work (model, tool and API
  changes, pricing, Cloudflare/Workers AI). Funding, hype and papers rank `skip`.

### Duplicates
- Articles are merged by canonical URL first, then by normalized title (lowercased, punctuation and
  publisher suffix removed). A merged Article shows "also in …" with the other Sources.

### The Brief
- One Brief per day, one section per Topic, ordered by the most important Article in each.
- A Source failure or an exhausted AI budget never blanks the Brief. It is built from what exists,
  with a visible status line (for example "2 Sources failed; summaries skipped for AI").
- A Source that fails on 3 mornings in a row is flagged in Settings.
- The archive screen lists the last 30 days of Briefs.

### Run schedule (changes ADR 0003's numbers, not its idea)
- Today the run is 12 cron ticks (`*/5 22 * * *`) with the step number taken from the cron minute.
  Two Topics have about 15 feeds, which does not fit 12 ticks.
- New: collection ticks run every 2 minutes in the 22:00–22:58 UTC hour (30 ticks). Each tick picks
  the next Source that has not been collected today **from D1 state**, not from the minute, so the
  schedule and the Source count are decoupled and a failed tick is retried by the next one.
- A separate tick at 23:00 UTC (06:00 UTC+7) writes the Brief. Time and time zone are settings
  shown in the app; the cron string still has to match (ADR 0003 consequence stays).
- Refresh (behind the secret) runs the same steps now.

### Cleanup
- Articles and Briefs older than 30 days are deleted by the same morning run, in small batches.

### Access
- Reading is public (unchanged). Saving Topics and Refresh need one secret (today's `ADMIN_TOKEN`).
  The PWA asks for it once per phone and remembers it in the browser.
- Telegram is removed from the MVP. `TELEGRAM_*` secrets are no longer read.

## Data model changes (`schema.sql`)

New: `topics (id, name, focus, position)`, `sources (id, topic_id, name, url, kind, fail_streak,
last_ok)` with `kind` = `rss` or `cisa`, and `keywords` per Topic (replaces `watch_entries`).
`items` gains `topic_id` and `importance`; `severity` stays for the Security display. `digests`
gets a structured body (sections per Topic) instead of one markdown blob.

## Migration

- The live app keeps running. The new version is built and tested beside it and replaces it when the
  owner approves.
- Existing Watch list entries become the Security Topic's keywords. Old Briefs and Articles stay
  readable and are assigned to the Security Topic. Deployers run `npm run db:init` once.
- `CHANGELOG.md` records the change under Unreleased, in the same pull request.

## Free-plan budget

- AI: about 200–500 neurons a day today for one Topic. Two Topics are expected to stay well under the
  10,000/day limit, and the per-run Article cap is the guard. To be measured after the first week.
- CPU: each tick still collects one Source, so the 10 ms limit is unchanged. Re-matching Articles when
  keywords change must be tested with a few hundred rows (as in the Watch list spec).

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
- Saving a Topic checks that a feed address looks valid but does not fetch it; the first collection
  reports a bad feed.

## Decisions to record as ADRs once approved

- Topic as the unit of configuration (ADR 0006).
- State-driven collection ticks, replacing minute-numbered steps (amends ADR 0003).
- RSS-only Sources for the MVP (extends ADR 0001).
