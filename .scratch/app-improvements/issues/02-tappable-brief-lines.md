# 02: Tappable Brief lines

**What to build:** Every bullet in a Brief's Act now and Worth knowing parts links to the Article it is about. The AI is told each Article's id and ends every bullet with a citation of exactly one id; ids the AI invented are removed before the Brief is stored, and a bullet without a valid citation stays plain text. In the app, a cited bullet is a link that opens the original page in a new tab, with its Source and Severity shown small beneath it. Share on the Brief and the Telegram message replace citations with the real Article URLs, and drop any that cannot be resolved. When the AI is down, the titles-only Brief still cites each Article. Briefs stored before this change keep rendering as they do today. The app's offline cache picks up the new code on existing installs.

Spec: `docs/specs/2026-12-09-tappable-brief-design.md`. Plan: `docs/plans/2026-12-09-tappable-brief.md` (Tasks 1, 2, 3 and 4; skip the test-helper part of Task 3, which ticket 01 provides).

**Blocked by:** 01 (Worker-level test harness).

**Status:** ready-for-agent

- [ ] A Brief written with a cited Article id stores that citation; a citation to an id not given to the AI is removed
- [ ] The titles-only fallback Brief cites each Article's id
- [ ] A Brief bullet with a valid citation opens the Article's original page in a new tab and shows its Source and Severity
- [ ] A bullet with no citation, an unknown citation, or from an older Brief renders as plain text with no visible `(#…)`
- [ ] Share on the Brief produces text with Article URLs and no `(#…)` markers
- [ ] The Telegram message has the Article URL on each cited line and no `(#…)` markers
- [ ] Unit tests cover citation parsing, dropping invented ids, the fallback, and marker-to-URL conversion; a Worker-level test covers the stored Brief and the returned Article URLs
- [ ] One manual browser pass: a linked bullet, an unlinked bullet, and an old-style Brief
- [ ] The change stays inside the free plan: no extra AI calls and no article-page fetches
