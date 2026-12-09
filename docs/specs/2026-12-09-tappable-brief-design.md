# Tappable Brief lines

Status: design approved, awaiting spec review

## Problem

Each bullet in the Brief's Act now and Worth knowing parts is free text written by the AI. There is
no link from a bullet to the Article it came from, so the owner cannot verify a "patch this" line
without searching the All news tab.

## Decision

The AI cites the Article it is writing about. Each bullet ends with `(#<id>)`, where `<id>` is the
database id of an Article. The PWA turns that marker into a link to the original page.

Rejected: matching bullets to Articles after the fact by word overlap (can link a merged bullet to
the wrong story), and letting the AI return only ids while the app writes the lines (loses the
written Brief).

## Behaviour

**Writing the Brief** (`src/ai.js`, `buildDigest` in `src/index.js`)
- `buildDigest` also selects `id`. Each line passed to the AI becomes
  `#<id> [severity] [WATCH: …] title (source): summary`.
- The prompt adds a rule: end every bullet with exactly one citation `(#<id>)`, the most relevant one.
- `cleanDigest` keeps `(#n)` markers and still strips the copied `[severity]`, `[WATCH]` and source
  labels. A new step removes any `#n` that is not one of the ids given to the AI, so an invented id
  never reaches storage. A bullet left without a valid marker stays as plain text.
- The no-AI fallback (titles only) appends `(#id)` itself, so those bullets are always linked.

**Storage and API**
- No schema or API change. `digests.body` keeps the markers inline. The PWA resolves ids against the
  `items` list it already loads, which covers the same 30-hour window the Brief was written from.
- Briefs stored before this change have no markers and render as they do today.

**Telegram** (`notifyTelegram`)
- Each `(#n)` is replaced with the Article's URL on the same line. The 23:00 run already holds the
  Articles in memory. An id that cannot be resolved is dropped.

**PWA** (`public/app.js`)
- `parseBrief` splits the marker off each bullet. The bullet text becomes a link that opens the
  Article in a new tab, with its Source and Severity chip shown small below.
- Share on the Brief replaces markers with URLs so the pasted text has real links.
- An unresolved or missing marker renders the bullet as plain text.

## Assumptions

- One link per bullet; no multi-source bullets.
- Tapping opens the external page directly, not the Article card in All news.
- No `GLOSSARY.md` change: "Brief" and "Article" are already the right terms.
- Older Briefs whose Articles have left the 200-item window show plain text.

## Testing

Unit tests (`node --test`, existing style):
- `cleanDigest` keeps valid ids and drops ids not in the given set; labels are still stripped.
- The titles-only fallback appends the right ids.
- Marker-to-URL conversion for Telegram and Share, including an unresolvable id.

One manual browser pass: linked bullet, unlinked bullet, and an old Brief without markers.

## Out of scope

Reworking Brief wording, linking inside All news, multiple sources per bullet.
