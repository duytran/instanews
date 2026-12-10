# Drop Hono and Zod from the stack plan; keep Vitest

The Phase 1 spec planned three follow-ups after TypeScript: Vitest, Hono and Zod. Reviewing the
stack after Phase 1 shipped, only Vitest earns its place.

- **Hono is dropped.** The API is four routes in about 60 lines. A router adds a dependency and
  startup CPU against the 10 ms free-plan limit (ADR 0002) and fixes nothing that hurts today.
  Revisit if the API grows past about 10 routes.
- **Zod is dropped.** `validateEntries` is about 20 lines and the app reads five reply shapes.
  The shared types in `shared/types.ts` already catch drift between the Worker and the app at
  compile time. Zod would add bundle size and CPU for runtime checks nobody has needed. If the app
  ever meets a malformed reply, add a small hand-written check for that reply.
- **Vitest is kept** as the next phase: running tests inside the Workers runtime against a real D1
  replaces the `node:sqlite` helper and is closer to production, for one dev dependency.

CI (GitHub Actions: typecheck, test, build) is added alongside, so no PR merges unchecked. A linter
or formatter is deliberately not added: strict `tsc` with no `any` covers most of it and a formatter
would only add diff noise.

## Considered Options

- **Do all three phases as planned**: rejected; two of the three cost free-plan CPU and bundle size
  for no current problem.
- **Add ESLint, Prettier or Biome**: rejected for now; the codebase is small and consistent.

## Consequences

- Phases 3 and 4 of the Phase 1 spec are cancelled; `validateEntries` and the `if (p === '/api/…')`
  chain stay.
- The next piece of stack work is Vitest, then a failure alert (see the GitHub issues).
