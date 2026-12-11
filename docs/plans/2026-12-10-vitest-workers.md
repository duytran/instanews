# Vitest in the Workers runtime: plan

Spec: `docs/specs/2026-12-10-vitest-workers-design.md`. Ticket: #20. One pull request.

1. Spike: install `vitest`, `vite` and `@cloudflare/vitest-plugin`; run one test that reads D1 and
   calls the Worker. Confirm `npm ci` works from the lockfile.
2. Add `vitest.config.ts`, `wrangler.test.jsonc`, `test/setup.ts` and `test/env.d.ts`.
3. Replace the fake D1 in `test/helpers/env.ts` with the real `env.DB`; keep the fake AI helpers and
   add `present()` for narrowing.
4. Port the 9 test files: `assert.*` to `expect`, `node:test` to `vitest`; API tests use
   `exports.default.fetch`.
5. Point `tsconfig.test.json` at the plugin's types, set `"test": "vitest run"`, update `CLAUDE.md`.
6. `npm ci`, typecheck, test, build; open the PR.
