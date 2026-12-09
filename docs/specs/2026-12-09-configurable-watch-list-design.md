# Configurable Watch list

Status: design approved, awaiting spec review

## Problem

The Watch list is the `WATCH_KEYWORDS` var in `wrangler.jsonc`. Changing the owner's stack means
editing the file and redeploying. Matching also happens once, when an Article is collected, so a
newly added keyword never flags Articles already stored. A flat list also cannot express that
`nodejs` and `node.js` are the same thing, or that `render` (the hosting platform) is not the word
"render".

## Decision

The Watch list lives in D1 and is edited in the PWA. Each entry has a **name** and one or more
**aliases** (the match phrases). Example: `Node.js` → `node.js, nodejs, node js`;
`Render` → `render.com, render hosting`.

Rejected: keep editing `wrangler.jsonc` (the friction this removes); a curl-only endpoint with no
screen (not usable from a phone); must-also-mention context words (more to configure and build than
needed for now).

## Behaviour

**Storage** (`schema.sql`)
- New table `watch_entries (id INTEGER PRIMARY KEY, name TEXT, aliases TEXT, position INTEGER)`;
  `aliases` is comma-separated.
- Applied with `CREATE TABLE IF NOT EXISTS`. The README documents one command to apply it to an
  existing D1.
- Seed: when the table is empty, entries are built from `WATCH_KEYWORDS` (name = alias = keyword).
  After the first save from the app the table is the only source and the var is ignored.

**Matching** (`matchWatch` in `src/index.js`)
- Takes entries rather than a flat list. An Article matches an entry when any alias is a whole-word,
  case-insensitive hit in its title or Excerpt (the current rule, applied per alias).
- `watch_hit` stores entry **names**, so chips and the "My stack" filter show `Render`, not
  `render.com`.
- Unchanged downstream: Watch matches sort first, drive Act now, and the Brief prompt receives the
  entry names.

**API** (reads public, writes need the admin token, like `/api/run`)
- `GET /api/watch` → `{ entries: [{ id, name, aliases: [] }] }`. `GET /api/digest` still returns
  `watch` as a list of names.
- `PUT /api/watch` replaces the whole list and returns the saved entries. Limits: 30 entries, 10
  aliases each, names and aliases 1–40 characters. A violation returns 400 with a message. Without
  a valid token it returns 401.
- After a save, Articles inside the 3-day collection window are re-matched and their `watch_hit`
  rewritten in one batch. Older Articles keep their flags (outside the Brief window).
- CPU risk: re-matching a few hundred rows must fit the 10 ms free-plan limit (ADR 0002/0003). Test
  with a few hundred rows; if it does not fit, re-match in chunks of the same size as a run step.

**PWA** (`public/`)
- A "My stack" button next to the day picker opens an edit screen: one row per entry (name and
  comma-separated aliases), Add, Remove, Save.
- Save asks for the admin token the first time (same prompt and storage as Refresh).
- A hint explains whole-word matching and tells the owner to use a specific alias for ambiguous
  names (`render.com`, not `render`).
- No new libraries, no build step.

## Assumptions

- One shared list for the single owner; no accounts (spec: out of scope).
- Matching stays on title and Excerpt only; collection is unchanged.
- The README shows `Render` and `Medusa` style entries as examples, not as defaults.
- The `GLOSSARY.md` entry for Watch list gets a line noting that entries have aliases; "Watch
  match" and "Watch list" keep their meanings.

## Testing

Unit tests (`node --test`):
- Aliases match; whole-word edges (`php` vs `phishing`, `node.js` vs `nodejs`); names reported, not
  aliases.
- Seeding from `WATCH_KEYWORDS` when the table is empty.
- Validation limits; `PUT` without the token returns 401.
- Re-match after save updates stored `watch_hit` values.

These API tests are the first Worker-level tests the main spec called for. One manual browser pass
on the edit screen.

## Out of scope

Context-word matching, per-feed filtering, matching beyond title and Excerpt, multiple users.
