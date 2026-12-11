# InstaNews

A personal, $0 Cloudflare app that collects news on the owner's Topics (Security and AI to start) every
morning from RSS feeds (and CISA's exploited-vulnerabilities list for Security), summarizes it with
Workers AI, and shows one morning Brief with a section per Topic in a mobile PWA. See `README.md` for deploy steps.

- `src/` — the Worker (TypeScript): `feeds.ts` (RSS parsing), `topics.ts` (Topics, Sources, starter data), `collect.ts` (collect the next due Source), `summarize.ts` + `ai.ts` (Summaries), `brief-build.ts` (the Brief per Topic), `index.ts` (phases, cron, API), `watch*.ts` (Watch lists per Topic); `env.d.ts` types the secrets
- `web/` — the PWA source (TypeScript: `app.ts`, `sw.ts`); `shared/` — code the Worker and the PWA both import
- `public/` — files the Worker serves: static HTML/CSS/icons are committed, `app.js` and `sw.js` are esbuild output (gitignored)
- `migrations/` — D1 changes as numbered files (`0000_initial.sql`, …): tests, `npm run db:local` and the live database all use them; never edit one that has been deployed, add the next number. `wrangler.jsonc` — bindings, crons, settings, and the PWA build hook
- `scripts/deploy.sh` — the only way to update the live app (checks, backup, migrations, deploy, live check; ADR 0007), run by hand or by the manual `Deploy` workflow in `.github/workflows/deploy.yml` (ADR 0008); `scripts/test-deploy.sh` tries it with stand-ins. Update the script in the same change as anything it checks (database name, a new secret)
- `npm test` — Vitest inside the Workers runtime with a real local D1 (`vitest.config.ts`, `wrangler.test.jsonc`); `npm run dev` — local Worker + PWA build (Workers AI calls go to the real account)
- `npm run typecheck` — strict `tsc` over the PWA, the Worker and the tests (no `any`); `npm run build` — build the PWA into `public/`
- `npm run types` — regenerate `worker-configuration.d.ts` (the `Env` type) after editing `wrangler.jsonc`; never import named non-function exports from `src/index.ts` (Cloudflare rejects them)
- Tests are `.ts` in `test/`, run by Vitest in workerd. `test/setup.ts` applies the files in `migrations/` and clears the tables before each test. `wrangler.test.jsonc` has no `ai` binding (it needs a login): pass a fake with `makeEnv({ AI: aiReplying(...) })` from `test/helpers/env.ts`, or go through `exports.default.fetch` for API tests. Keep its `compatibility_date` in step with `wrangler.jsonc`.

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

Add every user-visible change, and every change deployers must act on (such as a new migration or secret, which `scripts/deploy.sh` handles),
to `CHANGELOG.md` under **Unreleased**, in the same pull request. Use the glossary terms.
