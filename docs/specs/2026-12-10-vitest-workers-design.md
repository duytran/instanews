# Vitest in the Workers runtime (Phase 2)

Status: implemented in the pull request that closes #20.

## Problem

The tests ran on `node:test` against an 87-line fake D1 built on `node:sqlite`. It only implemented
the calls the Worker happens to make, so a test could pass where real D1 would not.

## Decisions (from the design interview)

- All 9 test files run in the Workers runtime (workerd) with the real local D1. One runner, one
  config, one `npm test`. Pure tests (`brief`, `parse`, `watch`) moved too.
- Ported in one pull request; `node:test`, `node:assert` and the fake D1 are gone.
- Workers AI stays faked. Its binding is remote-only and needs a Cloudflare login, so
  `wrangler.test.jsonc` leaves it out and tests pass a fake `AI` in the env.
- API tests go through `exports.default.fetch` (real routing and bindings); pipeline tests call
  `runStep` and friends directly with `makeEnv({ AI: ... })`.

## What differs from the plan in the interview

- **Package:** `@cloudflare/vitest-pool-workers` is deprecated and renamed `@cloudflare/vitest-plugin`.
  The old one ships a workerd that rejects `compatibility_date` 2026-12-01 (newest 2026-08-22), so
  the new one is required.
- **No Vitest 4 pin:** the new plugin supports Vitest 4.1 and 5. We use Vitest 5.1.
- **`vite` is a direct dev dependency:** with npm 10.9.2, installing Vitest's peer set crashes
  (`Cannot read properties of null (reading 'edgesOut')`) and `npm ci` rejects a lockfile that lacks
  `vite` 8. Declaring `vite` makes `npm ci` work, which CI needs.
- **TypeScript 7 works** with the plugin; `tsc` is unchanged.

## How it works

- `vitest.config.ts` uses `cloudflareTest({ wrangler: { configPath: './wrangler.test.jsonc' } })`.
- `wrangler.test.jsonc`: same `main` and D1 binding, test `vars` (`ADMIN_TOKEN`, `WATCH_KEYWORDS`
  `php`, ...), no `ai`, no build step.
- `test/setup.ts` applies `schema.sql` (imported with `?raw`) and empties `items`, `digests` and
  `watch_entries` before every test.
- Tests share the Worker's isolate, so `globalThis.fetch` mocks apply to the Worker too.

## Checks

- `npm ci`, `npm run typecheck`, `npm test` (40 tests) and `npm run build` pass; CI runs the same.
- Not covered: Workers AI itself (still faked).
