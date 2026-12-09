# InstaNews

A personal, $0 Cloudflare app that collects security news every morning from RSS feeds and the
CISA exploited-vulnerabilities list, summarizes it with Workers AI, and shows a morning brief in a
mobile PWA (optionally pushed to Telegram). See `README.md` for deploy steps.

- `src/` — the Worker: `feeds.js` (sources + parsing), `ai.js` (summaries + brief), `index.js` (pipeline, cron, API)
- `web/` — the PWA source (TypeScript: `app.ts`, `sw.ts`); `shared/` — code the Worker and the PWA both import
- `public/` — files the Worker serves: static HTML/CSS/icons are committed, `app.js` and `sw.js` are esbuild output (gitignored)
- `schema.sql` — D1 tables; `wrangler.jsonc` — bindings, crons, settings, and the PWA build hook
- `npm test` — tests; `npm run dev` — local Worker + PWA build (Workers AI calls go to the real account)
- `npm run typecheck` — strict `tsc` over the PWA; `npm run build` — build the PWA into `public/`

## Constraints

- Must stay inside Cloudflare's free plan: 10 ms CPU per Worker run, 10,000 Workers AI neurons/day.
  Keep each run small (see `docs/adr/`).
- Never fetch article pages; read feeds only (see ADR 0001).
- The PWA is TypeScript built with esbuild (see ADR 0004); no UI framework, and keep the bundle small.

## Agent skills

### Issue tracker

Specs and tickets live as local markdown files under `.scratch/`. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default triage roles, label string equal to the role name. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
