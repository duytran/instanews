# InstaNews

A personal, $0 Cloudflare app that collects security news every morning from RSS feeds and the
CISA exploited-vulnerabilities list, summarizes it with Workers AI, and shows a morning brief in a
mobile PWA (optionally pushed to Telegram). See `README.md` for deploy steps.

- `src/` — the Worker: `feeds.js` (sources + parsing), `ai.js` (summaries + brief), `index.js` (pipeline, cron, API)
- `public/` — the PWA (plain HTML/CSS/JS, no build step), served by the same Worker
- `schema.sql` — D1 tables; `wrangler.jsonc` — bindings, crons, settings
- `npm test` — tests; `npm run dev` — local Worker (Workers AI calls go to the real account)

## Constraints

- Must stay inside Cloudflare's free plan: 10 ms CPU per Worker run, 10,000 Workers AI neurons/day.
  Keep each run small (see `docs/adr/`).
- Never fetch article pages; read feeds only (see ADR 0001).
- No build tooling for the PWA; keep it dependency-free.

## Agent skills

### Issue tracker

Tickets are GitHub issues on `duytran/instanews`; specs live in `docs/specs/` and plans in `docs/plans/`. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default triage roles, label string equal to the role name. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

## Changelog

Add every user-visible change, and every change deployers must act on (such as running `npm run db:init`),
to `CHANGELOG.md` under **Unreleased**, in the same pull request. Use the glossary terms.
