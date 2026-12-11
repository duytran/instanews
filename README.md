# InstaNews – morning brief

A $0 Cloudflare app that collects news on the **Topics** you follow (Security and AI to start) every
morning, has AI summarize it, flags anything that touches **your** things, and shows one Brief with a
section per Topic in a mobile PWA.

```
22:00–22:58 UTC  cron, every 2 min: collect the next Source not yet collected today
                 → store in D1 → AI summarize new items
23:00 UTC        cron: AI writes the Brief, one section per Topic (ACT NOW / WORTH KNOWING)
                 (23:00 UTC = 06:00 in UTC+7)
anytime          PWA reads /api/digest and /api/items; refresh button runs all steps now
```

A **Topic** has a name, its **Sources** (RSS or Atom feed URLs you paste), a **Watch list** and a
one-line focus that tells the AI what matters to you. You edit Topics in the app.

**Why it isn't blocked:** it reads the sites' **RSS feeds** (made for machines) and the CISA
Known Exploited Vulnerabilities list. It never scrapes article pages.

**Why it stays free:** Workers free plan (100k requests/day, 10 ms CPU per run), D1 free (5 GB),
Workers AI free (10,000 neurons/day; a day with two Topics should use well under that). The morning job
is split into one Source per run so each run stays tiny, and `MAX_TOPICS` caps the AI work.

## Deploy (about 5 minutes)

```bash
npm install
npx wrangler login                      # once
npx wrangler d1 create instanews        # copy the database_id into wrangler.jsonc
npm run db:init                         # create tables in the remote D1
npx wrangler secret put ADMIN_TOKEN     # any long random string; protects the refresh button
npm run deploy
```

Open the `https://instanews.<you>.workers.dev` URL on your phone → browser menu →
**Add to Home Screen**. Tap the ⟳ button once (it asks for ADMIN_TOKEN) to fill it right away.

**Upgrading an existing deployment** (one created before Topics): run `npm run db:migrate` once, then
`npm run db:init`. Your Watch list and old Articles move to the Security Topic. A new deployment only
needs `npm run db:init`; do not run the migration on it. For a local database made before Topics, use
`npm run db:migrate:local` and then `npm run db:init:local`.

## Customize

Vars in `wrangler.jsonc` → `vars` (redeploy after editing):

| var | what |
|---|---|
| `WATCH_KEYWORDS` | first-time default for the Security Topic's Watch list, e.g. `wordpress,nginx,php`. Ignored once Topics exist. |
| `TZ_OFFSET_HOURS` | your UTC offset, used for the day label |
| `AI_MODEL` | any Workers AI text model |
| `SUMMARIES_PER_RUN` | cap on AI work per run |
| `MAX_TOPICS` | most Topics the app allows (each costs AI calls) |

- **Topics, Sources and Watch lists:** edit them in the app (`GET /api/topics`, `PUT /api/topics` with
  the admin token). The starter Sources are in `src/topics.ts`. Anything with an RSS/Atom feed works.
- **Time:** edit `triggers.crons` (UTC). If you change `"0 23 * * *"`, change the same string in
  `scheduled()` in `src/index.ts`.

### Watch list

Each Topic has a Watch list of entries with a **name** (shown on the ⚑ chip) and **match phrases**.
Matching is whole-word and ignores case. Examples:

| Name | Match phrases |
|---|---|
| Node.js | `node.js, nodejs, node js` |
| Render | `render.com, render hosting` |
| Claude | `claude, anthropic` |

For a name that is also a common word, use specific phrases (`render.com`, not `render`). Saving asks for
your admin token the first time; stories from the last 3 days are re-checked right away.

## Local dev

```bash
cp .dev.vars.example .dev.vars && npm run db:init:local
npm run dev          # http://localhost:8787 (Workers AI calls go to your account)
npm test             # tests
npm run typecheck    # strict TypeScript check of the app, the Worker and the tests
npm run types        # regenerate the Env types after editing wrangler.jsonc
```

The app is written in TypeScript in `web/` and `shared/` and bundled by esbuild into `public/app.js`
and `public/sw.js` (not committed). `npm run dev` and `npm run deploy` both build it for you, and
`npm run dev` rebuilds it when you edit those folders. `npm run build` builds it on its own, and
`npm run deploy` refuses to deploy while `npm run typecheck` fails.
