# InstaNews

A personal, $0 Cloudflare app that collects security news every morning from RSS feeds and the
CISA exploited-vulnerabilities list, summarizes it with Workers AI, and shows a morning brief in a
mobile PWA (optionally pushed to Telegram). See `README.md` for deploy steps.

- `src/` — the Worker (TypeScript): `feeds.ts` (sources + parsing), `ai.ts` (summaries + brief), `index.ts` (pipeline, cron, API), `watch*.ts` (Watch list); `env.d.ts` types the secrets
- `web/` — the PWA source (TypeScript: `app.ts`, `sw.ts`); `shared/` — code the Worker and the PWA both import
- `public/` — files the Worker serves: static HTML/CSS/icons are committed, `app.js` and `sw.js` are esbuild output (gitignored)
- `schema.sql` — D1 tables; `wrangler.jsonc` — bindings, crons, settings, and the PWA build hook
- `npm test` — tests; `npm run dev` — local Worker + PWA build (Workers AI calls go to the real account)
- `npm run typecheck` — strict `tsc` over the PWA, the Worker and the tests (no `any`); `npm run build` — build the PWA into `public/`
- `npm run types` — regenerate `worker-configuration.d.ts` (the `Env` type) after editing `wrangler.jsonc`; never import named non-function exports from `src/index.ts` (Cloudflare rejects them)
- Tests are `.ts` run by Node's type stripping: use erasable syntax only (no `enum`, namespaces or constructor parameter properties) and `.ts` extensions in relative imports

## Constraints

- Must stay inside Cloudflare's free plan: 10 ms CPU per Worker run, 10,000 Workers AI neurons/day.
  Keep each run small (see `docs/adr/`).
- Never fetch article pages; read feeds only (see ADR 0001).
- The PWA is TypeScript built with esbuild (see ADR 0004); no UI framework, and keep the bundle small.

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
