# TypeScript and an esbuild build (Phase 1)

Status: design approved, awaiting spec review

## Context: four phases

The owner wants a better stack than hand-written JavaScript. That is four independent pieces, each
with its own spec, plan and PRs, done in this order:

1. **TypeScript + esbuild PWA build + typed `Env`** (this spec).
2. **Vitest**, ideally inside the Workers runtime with a real D1 (replaces the `node:sqlite` helper).
3. **Hono** routing (replaces the `if (p === '/api/…')` chain).
4. **Zod** validation shared by the Worker and the app (replaces `validateEntries`).

Phases 2 to 4 get their own brainstorm after Phase 1 merges. Nothing in this spec adds a library
beyond `typescript` and `esbuild`.

## Problem

The code base (about 1,400 lines of JavaScript: Worker, PWA, tests) has no types. The Worker and the
PWA agree on JSON shapes (`/api/digest`, `/api/items`, `/api/watch`) only by convention, and a
shared module (`public/brief.js`) is imported by both. Mistakes show up at runtime, or not at all.

## Decision

Convert everything to TypeScript, including the PWA, and add a small build for the PWA. This
reverses the project rule "No build tooling for the PWA" (`CLAUDE.md`), which is recorded in a new
ADR.

Rejected: Worker-only TypeScript with a JSDoc-typed PWA (keeps two dialects and no type sharing for
the client); JSDoc-only types over `.js` files (no real `.ts`); a Vite toolchain (a second dev server
and heavier config for a ~200-line app); `tsc` emit with no bundler (the shared module stays a
separate file, so the service worker would have to list every output file).

## Behaviour

Nothing the owner sees changes. Success is "identical behaviour, now typed".

**Layout**

```text
src/      Worker, *.ts          (wrangler compiles it; main -> src/index.ts)
web/      PWA source: app.ts, sw.ts
shared/   code used by both: brief.ts (was public/brief.js), types.ts
public/   served files. Static ones stay committed (index.html, style.css, icons,
          manifest.webmanifest); app.js and sw.js become gitignored build output
test/     *.test.ts, helpers/env.ts
scripts/  build.mjs
```

**Language rules**
- Big-bang rename of `src/`, `test/`, `public/app.js`, `public/sw.js` and `public/brief.js`;
  no `allowJs` transition.
- `strict: true`, plus `erasableSyntaxOnly`, so every file can also run under Node's type stripping
  (no `enum`, namespaces or parameter properties).
- Relative imports carry the `.ts` extension (`import … from './watch.ts'`). Node's type stripping,
  wrangler (esbuild) and the PWA build all accept it, and `tsc` is configured with
  `allowImportingTsExtensions` and `noEmit`.
- No `any` escapes in the converted code; a genuinely unknown value is typed `unknown` and narrowed.

**Build** (`scripts/build.mjs`, esbuild)
- `web/app.ts` → `public/app.js` as an ES module (loaded with `type="module"` as today).
- `web/sw.ts` → `public/sw.js` as a classic script (service worker).
- `shared/brief.ts` is bundled into `app.js`, so the service worker's cache list stays
  `/, /index.html, /style.css, /app.js, /icon.svg, /manifest.webmanifest`.
- Supports a watch mode. `wrangler.jsonc` gets a `build.command` that runs the script and a
  `watch_dir` covering `web/` and `shared/`, so `npm run dev` stays one command.
- Output files `public/app.js` and `public/sw.js` are added to `.gitignore`.
- The Worker is not bundled by this script; wrangler compiles `src/index.ts` itself, importing
  `shared/*.ts` directly.

**Scripts**
- `npm run typecheck`: `tsc --noEmit` over all projects (below). Must be clean.
- `npm run build`: the PWA build.
- `npm test`: unchanged in intent, now running `.ts` files with Node's type stripping.
  `engines.node` becomes `>=22.18` (unflagged type stripping).
- `npm run deploy`: typecheck, then build, then `wrangler deploy`. A type error blocks a deploy.

**Types**
- `wrangler types` generates the `Env` for the D1, AI and variable bindings into
  `worker-configuration.d.ts` (committed). Secrets (`ADMIN_TOKEN`, `TELEGRAM_BOT_TOKEN`,
  `TELEGRAM_CHAT_ID`) are declared by hand in `src/env.d.ts` because they are not in
  `wrangler.jsonc`.
- `shared/types.ts` holds the API's JSON shapes: Article, Brief, WatchEntry and the `/api/digest`,
  `/api/items`, `/api/watch` and `/api/run` responses. Both the Worker and the app import them, so
  the client can no longer disagree with the server.
- Two TypeScript projects keep environments apart: `src/` (and `test/`) see the Workers types and
  not `document`; `web/` sees the `DOM` lib and not `D1Database`. `shared/` must compile under
  both.

**Docs and constraints**
- `CLAUDE.md`: the PWA rule becomes "The PWA is built with esbuild from TypeScript in `web/`; no UI
  framework."
- New `docs/adr/0004-typescript-and-esbuild-build.md` records the reversal and the rejected options.
- `README.md` local dev and deploy sections describe the new scripts and layout.

## Assumptions

- No CI is added (there is none today); `typecheck` is an npm script.
- Tests stay on `node:test` until Phase 2.
- No behaviour, API or schema change; `GLOSSARY.md` is untouched.
- The built `public/app.js` is not committed; deploy always builds first.
- The service-worker cache name is bumped (`instanews-v4`) so installed copies pick up the new
  bundle.

## Risks to confirm first (first plan task)

- `wrangler dev` runs `build.command` and rebuilds on `watch_dir` changes with the static-assets
  setup (`run_worker_first` for `/api/*`).
- wrangler's own TypeScript compile accepts `.ts` import extensions and the `shared/` directory
  outside `src/`.
- Node's type stripping runs every converted test file (including the `node:sqlite` helper) under
  `node --test` with no flags beyond the existing warning filter.

If the first check fails, the fallback is a separate `npm run dev` step that runs the build in watch
mode beside `wrangler dev`; nothing else in this design changes.

## Testing

- All 40 existing tests pass, converted to `.ts`, with the same assertions.
- `npm run typecheck` is clean.
- `wrangler dev` starts (the existing guard test only proves the Worker module's named exports are
  functions; Worker startup is also checked by running the dev server).
- In the browser: the Brief and All news render, the My stack dialog saves, the service worker
  registers and caches `app.js`, and the console has no errors.
- `npm run build` output contains no references to `shared/` source paths (everything is bundled).

## Out of scope

Vitest, Hono, Zod, any UI framework, any API or schema change, CI.
