# InstaNews – morning security brief

A $0 Cloudflare app that collects security news every morning, has AI summarize it,
flags anything that touches **your** stack, and shows it in a mobile PWA (optionally
also sends it to Telegram).

```
22:00–22:55 UTC  cron, every 5 min: fetch 1 source → store in D1 → AI summarize new items
23:00 UTC        cron: AI writes the brief (ACT NOW / WORTH KNOWING) → optional Telegram
                 (23:00 UTC = 06:00 in UTC+7)
anytime          PWA reads /api/digest and /api/items; refresh button runs all steps now
```

**Why it isn't blocked:** it reads the sites' **RSS feeds** (made for machines) and the CISA
Known Exploited Vulnerabilities list. It never scrapes article pages.

**Why it stays free:** Workers free plan (100k requests/day, 10 ms CPU per run), D1 free (5 GB),
Workers AI free (10,000 neurons/day; one day here uses roughly 200–500). The morning job is split into
one source per run so each run stays tiny.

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

## Customize

All in `wrangler.jsonc` → `vars` (redeploy after editing):

| var | what |
|---|---|
| `WATCH_KEYWORDS` | first-time default for your stack, e.g. `wordpress,nginx,php,laravel`. Once you save a list in the app (the layers button), the app's list is used instead and this var is ignored. |
| `TZ_OFFSET_HOURS` | your UTC offset, used for the day label |
| `AI_MODEL` | any Workers AI text model |
| `SUMMARIES_PER_RUN` | cap on AI work per run |

- **Sources:** edit `FEEDS` in `src/feeds.ts`. Anything with an RSS/Atom feed works.
- **Time:** edit `triggers.crons` (UTC). If you change `"0 23 * * *"`, change the same string in
  `scheduled()` in `src/index.ts`.

### My stack (Watch list)

Tap the layers button in the app to choose the technologies you follow. Each entry has a **name** (shown
on the ⚑ chip) and **match phrases**. Matching is whole-word and ignores case. Examples:

| Name | Match phrases |
|---|---|
| Node.js | `node.js, nodejs, node js` |
| Render | `render.com, render hosting` |
| Medusa | `medusa, medusajs` |

For a name that is also a common word, use specific phrases (`render.com`, not `render`). Saving asks for
your admin token the first time; stories from the last 3 days are re-checked right away.

**Upgrading an existing deployment:** run `npm run db:init` once more. It only creates the new
`watch_entries` table (everything else already exists), so it is safe to repeat.

## Telegram (optional, free push to your phone)

1. In Telegram, message **@BotFather** → `/newbot` → copy the token.
2. Send any message to your new bot, then open
   `https://api.telegram.org/bot<TOKEN>/getUpdates` and copy `chat.id`.
3. `npx wrangler secret put TELEGRAM_BOT_TOKEN` and `npx wrangler secret put TELEGRAM_CHAT_ID`.
4. Set `APP_URL` in `wrangler.jsonc` to your workers.dev URL so the message links back.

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
