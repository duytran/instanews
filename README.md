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

## Deploy

**First time** (about 5 minutes):

```bash
npm install
npx wrangler login                      # once
npx wrangler d1 create instanews        # copy the database_id into wrangler.jsonc, then commit it on main
scripts/deploy.sh                       # checks, creates the tables, deploys, asks for ADMIN_TOKEN
```

`ADMIN_TOKEN` is any long phrase you can type on your phone; the app asks for it once to refresh or
edit Topics. Open the `https://instanews.<you>.workers.dev` URL on your phone → browser menu →
**Add to Home Screen**, then tap the ⟳ button to fill it right away.

**Every update** is the same command, from an up-to-date `main` with nothing uncommitted:

```bash
scripts/deploy.sh --dry-run             # every check, and the migrations that would run; changes nothing
scripts/deploy.sh                       # check, back up, migrate, deploy, verify
```

It runs `npm run check`, backs up the database to `backups/` (ignored by git), applies new migrations
**before** the code that needs them, deploys, and checks from outside that the app answers and that
editing needs the admin token ([ADR 0007](docs/adr/0007-deploy-script.md)). It prints how to restore the
database and how to roll the code back. `scripts/check-live.sh <address>` runs that last check on its own,
and `scripts/test-deploy.sh` tries the script without touching Cloudflare.

### Deploy from GitHub

The same script can run on GitHub, started by hand and held for your approval
([ADR 0008](docs/adr/0008-deploy-from-github.md)). Set it up once, after your first deploy from a computer:

1. **Cloudflare token.** Dashboard → My Profile → API Tokens → Create Token → the template **Edit Cloudflare
   Workers**, then add **Account → D1 → Edit**, and limit it to your account. Be aware that D1 permission
   covers every database in the account, bakeryshop's included.
2. **GitHub environment.** Settings → Environments → New environment `production`. Add yourself under
   *Required reviewers* and set *Deployment branches* to `main` only.
3. **Two secrets in that environment** (not repository secrets), typed when asked:

   ```bash
   gh secret set CLOUDFLARE_API_TOKEN  --env production --repo duytran/instanews
   gh secret set CLOUDFLARE_ACCOUNT_ID --env production --repo duytran/instanews
   ```

4. **Run it.** Actions → Deploy → Run workflow, on `main`. Leave **dry run** ticked the first time; it needs
   your approval, runs every check and lists the migrations, and changes nothing. Untick it to deploy.

`ADMIN_TOKEN` is not stored in GitHub: set it once by hand (`npx wrangler secret put ADMIN_TOKEN`, or the
first `scripts/deploy.sh`). This repository is public, so the run's log is public too; the database backup
the script takes stays on the runner and is not uploaded. Your restore points are Cloudflare's Time Travel
and the bookmark printed in the log.

Database changes are the files in `migrations/`. A database created before Topics (and before this
script) is brought up to date by the same command; your Watch list and old Articles move to the
Security Topic. To try the migrations on your computer: `npm run db:local`.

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
cp .dev.vars.example .dev.vars && npm run db:local
npm run dev          # http://localhost:8787 (Workers AI calls go to your account)
npm test             # tests
npm run typecheck    # strict TypeScript check of the app, the Worker and the tests
npm run types        # regenerate the Env types after editing wrangler.jsonc
```

The app is written in TypeScript in `web/` and `shared/` and bundled by esbuild into `public/app.js`
and `public/sw.js` (not committed). `npm run dev` and `npm run deploy` both build it for you, and
`npm run dev` rebuilds it when you edit those folders. `npm run build` builds it on its own, and
`npm run deploy` refuses to deploy while `npm run typecheck` fails.
