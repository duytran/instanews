# Write the app in TypeScript and build the PWA with esbuild

The code started as hand-written JavaScript with no build step, which kept the project simple but
left the Worker and the PWA agreeing on JSON shapes only by convention. Both are being moved to
strict TypeScript, so the PWA now has a build: esbuild bundles `web/app.ts` and `web/sw.ts` (plus the
code in `shared/` that the Worker also imports) into the `public/app.js` and `public/sw.js` the Worker
serves. This reverses the earlier rule "no build tooling for the PWA".

Wrangler runs the build through `build.command` before `dev` and `deploy`, and again when `web/` or
`shared/` change while `dev` is running, so `npm run dev` stays a single command and a deploy cannot
ship a stale bundle. `npm run deploy` also type-checks first.

## Considered Options

- **Keep JavaScript, add JSDoc types**: rejected; two dialects and no real `.ts` files, and the
  client still could not share types with the server.
- **Vite**: rejected; a second dev server and heavier config for a PWA of a few hundred lines.
- **`tsc` emit with no bundler**: rejected; the shared module would stay a separate file, so the
  service worker would have to list every output file.
- **Worker in TypeScript, PWA left as plain JavaScript**: rejected; the shared code and API shapes
  are exactly where types help most.

## Consequences

- Only the built files are gitignored; a fresh checkout must run `npm run build` (or `dev`/`deploy`,
  which do it) before `public/app.js` exists.
- The service worker cache name must be bumped when the shell changes, so installed copies update.
- Builds are minified, except `node scripts/build.mjs --watch` (a standalone watcher), which stays readable for debugging.
- Still no UI framework, and the free-plan limits in ADR 0002 are unaffected: the Worker is not
  bundled by this step, and the PWA bundle is about 8 KB.
