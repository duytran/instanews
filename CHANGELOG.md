# Changelog

All notable changes to InstaNews are listed here, newest first. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/). There are no version numbers yet, so
releases are dated; user-visible changes go under **Unreleased** until they are deployed.

## Unreleased

### Changed

- **Lime theme.** The colours now come from shadcn's theme picker: olive-tinted greys with a lime primary (buttons, selected chips, progress bar), in light and dark. Muted text is a little darker than the picker's value so it stays readable on white.
- The whole app (Brief, News, Settings) now follows the shadcn/ui "neutral" style, written as plain CSS with no library: white or near-black surfaces, thin grey borders, small radius, a dark primary button, IBM Plex Sans for text and Space Grotesk for headings instead of Montserrat (self-hosted, about 88 KB), and severity badges kept for story labels. In dark mode, borders are soft see-through white lines (as in shadcn) instead of solid grey, so cards blend more smoothly.

- **News empty state explains itself.** An empty News list says either "No stories yet" with a **Fetch news now** button, or "No stories match" with **Show everything** when a Topic or filter is chosen (it was only "Nothing here.").
- **Bigger text and touch targets.** No text is smaller than 12 px (tab labels, chips, Brief card labels were 11 px), and the Topic chips, the Watch list / Urgent filters and **Share** are at least 44 px tall.
- **Settings Save stays enabled.** It no longer greys out before an edit; clicking it with nothing changed says "Nothing to save: no changes yet." **Discard changes** still works only after an edit.
- **Settings is a page, on desktop only.** The Settings sheet (popup) is now a page in the app, opened from the Settings tab or at `/#settings` (`/#topics` still works). It shows on screens 900 px wide or more, with the Topics in two columns and **Save** pinned above the tab bar; **Discard changes** reloads the saved Topics. On a phone the tab and the page are hidden, so the phone has only Brief and News and follows the system colours; it can fetch from the first-run Brief screen. The page follows the Figma Settings screens: a left sidebar (**Back to Brief**, then **Topics**, **Appearance** with colour-scheme swatches, **Fetch news**), a large light title with a green underline on each pane, and green pill buttons. Each Topic shows as one row (its name, feed and Watch list counts, a ⚠ when a feed keeps failing) that opens to its feeds and Watch list; a new Topic starts open. Inside it, each feed shows its name first with the address below in smaller grey text, and feeds and Watch list entries read as plain text (a box appears on hover or focus). Inside an open Topic the Feeds come first and the Watch list sits below them as one box of phrases: type a word, then a comma or Enter (or leave the box, or paste a comma-separated list) and it becomes a phrase chip; repeats are ignored, ✕ on a chip removes it, and Backspace on the empty box takes the last one back. An entry saved earlier with extra aliases keeps them (hover its chip to see them). **Unsaved changes are kept and shown:** **Save** and **Discard changes** work only after an edit, a note and a dot on the sidebar say "Unsaved changes", leaving Settings and coming back keeps your edits, **Discard changes** asks for a second click, and the browser warns before the page is closed with edits unsaved. **Mistakes show on the field:** a Topic name that is empty, repeated or too long, a feed address that is not a web address, a missing feed on a new Topic or a too-long phrase opens that Topic, outlines the field and says what is wrong (the browser's own form bubbles are off). **The admin token has an Access pane** (Settings sidebar) instead of the popup: Save and Fetch news send you there when no token is saved or it is refused, and your edits wait. The popup remains on the phone's first-run **Fetch news now**. **Add feed** is a round **+** icon in the Feeds header, and **Remove topic** is a trash icon on the Topic row that turns red and needs a second click.
- **Dark system colours on the installed app.** The manifest's `theme_color` and `background_color` are now the dark `#121513` (were cream), so Android no longer shows a light strip under the nav bar or a light splash screen. Remove and re-add the app to the home screen to pick it up.
- **New app icon.** A news sheet under a rising sun replaces the shield: `icon.svg` has a transparent background (browser tab and header logo), and `icon-192.png` / `icon-512.png` sit on a dark background, kept inside the maskable safe zone, for the home screen.
- **News list is paged.** `GET /api/items` returns 30 Articles at a time (`limit` up to 50, `cursor` for the next page) and filters by Topic, Watch list and urgency on the server; the News screen has a **Load more** button. The Brief's cited Articles now come with `GET /api/digest` (`cited`). New migration `0002_items_sort_index.sql` (applied by `scripts/deploy.sh`).
- **Keep 7 days.** The morning run now deletes Articles and Briefs older than 7 days (it was 30).
- **News badge** counts Articles published since you last opened News, not the total.

### Removed

- **Refresh button in the header.** **Fetch news now** moved into the Settings sheet (the Topics tab is now **Settings**, with a gear icon), so the home screen is clean; it closes the sheet and shows progress in the header.
- **Subtitle and "All news" chip.** The header no longer lists the Topics (the Topic strip does), and Watch list and Urgent are now toggles you can combine.
- **Day picker.** The header no longer has the "Yesterday" dropdown; the Brief always shows the latest day.

### Added

- **Light / dark switch.** Settings has an Appearance control (System, Light, Dark); the choice is remembered on this device and System follows the phone.
- **Easier Topics editor.** Feeds are one row each (address, name, remove) and the name fills in from the feed once this device has the admin token; Watch list phrases are chips. Open the editor directly at `/#topics`. The admin token field now allows password-manager autofill. New `GET /api/feed-title` (admin token) looks up a feed's title.
- **Deploy from GitHub.** A manual `Deploy` workflow (Actions → Deploy → Run workflow) runs
  `scripts/deploy.sh` on GitHub after a reviewer approves the `production` environment. It starts as a dry
  run and only runs from `main`. Setup is in the README; it needs a Cloudflare token stored in that
  environment. ([ADR 0008](docs/adr/0008-deploy-from-github.md))
- **One-command deploy.** `scripts/deploy.sh` checks the code and the Cloudflare account, backs up the
  database to `backups/`, applies new migrations before the code that needs them, deploys, and checks
  from outside that the app answers and its writes need the admin token (`scripts/check-live.sh`).
  `--dry-run` changes nothing. ([ADR 0007](docs/adr/0007-deploy-script.md))
- **Topics.** The Brief has one section per Topic, starting with **Security** and **AI**. A Topic has its
  own Sources (RSS or Atom feed URLs you paste), its own Watch list, and a one-line focus that tells the
  AI what matters to you. Topics are saved with `GET /api/topics` and `PUT /api/topics` (admin token).
  The starter Sources are seeded the first time the app runs.
- **Topics screen.** Edit Topics, their feeds and Watch lists in the app (the layers button), filter All
  news by Topic, and see each Topic's section in the Brief with the Topic's own labels. A Source that
  failed 3 mornings in a row is flagged there, and a status line shows when something failed.
- **Importance for other Topics.** Articles in Topics other than Security are rated must-read,
  good-to-know or skip; Security keeps critical, high, medium, low and info.
- **Honest Brief status.** When a Source fails or Summaries are still waiting, the Brief says so. A Source
  that failed 3 mornings in a row is flagged.
- The same story from two Sources of a Topic is stored once, with the other Sources listed.
- Briefs and Articles are kept for 30 days, and `GET /api/digest` lists the last 30 Briefs.
- **Tappable Brief lines.** Every bullet in Act now and Worth knowing links to the Article it is about,
  with its Source and Severity shown beneath. Share on the Brief and the Telegram message carry the
  real Article URLs. Bullets without a link, and Briefs from before this change, still read as plain
  text. ([#6](https://github.com/duytran/instanews/pull/6))
- **My stack.** The Watch list is edited in the app instead of in `wrangler.jsonc`. Each entry has a
  name and match phrases (for example `Render` matches `render.com, render hosting`), matched whole-word
  and ignoring case. Saving needs the admin token and re-checks stories from the last 3 days.
  `WATCH_KEYWORDS` stays as the first-time default.
  ([#7](https://github.com/duytran/instanews/pull/7), [#8](https://github.com/duytran/instanews/pull/8))
- **Watch list API.** `GET /api/watch` (public) and `PUT /api/watch` (admin token).
  ([#7](https://github.com/duytran/instanews/pull/7))

### Changed

- **New look.** The app follows the style of a newsletter-reader design: warm off-white (or a
  matching dark theme, following your phone), green accents, Montserrat type (self-hosted, 38 kB), and a
  bottom navigation bar (Brief, News, Topics) instead of top tabs. Buttons are at least 44 px. Installed
  copies refresh once because the service worker cache is now `instanews-v5`. Part 2: a Topic strip under the
  header filters the Brief and the news list (your choice is remembered); the Brief has a "Today" title,
  "Act now" in an amber card and a green heading per Topic; the news list is grouped under Today and
  Yesterday and a story's summary opens when you tap it. The Topics editor is a
  full-screen sheet on a phone with Save pinned at the bottom, a feed error shows right above the
  buttons, and "Remove topic" needs a second tap. The admin token is asked in a proper sheet (with
  Show/Hide) instead of the browser's popup, the refresh progress stays in the header, and when it
  finishes a short message says how many stories there are and what failed.
- **Deployers must act:** update with `scripts/deploy.sh` from now on (see Added). It brings an existing
  database up to date; your Watch list and old Articles move to the Security Topic, and Briefs from
  before Topics are shown as Security. `npm run db:init`, `db:migrate` and `schema.sql` are gone: the
  database is the files in `migrations/`, and `npm run db:local` applies them on your computer.
- The Morning run collects the next Source not yet collected today, on a tick every 2 minutes
  (`*/2 22 * * *`), instead of one fixed Source per tick. The Brief is still written at 23:00 UTC.
- `POST /api/run` takes `?phase=collect` (repeat until `remaining` is 0; `&reset=1` starts the day
  again) or `?phase=digest`, instead of `?step=N`. `GET /api/digest` returns a `sections` list.
- `GET /api/watch` and `PUT /api/watch` are replaced by `/api/topics`: each Topic has its own Watch list.
- `WATCH_KEYWORDS` only seeds the Security Topic's Watch list the first time the app runs.
  ([#7](https://github.com/duytran/instanews/pull/7))
- The Watch list no longer comes from `WATCH_KEYWORDS` once you have saved a list in the app.
  ([#7](https://github.com/duytran/instanews/pull/7))
- **The app is built before it is served.** The PWA is now written in TypeScript and bundled by esbuild
  into `public/app.js` and `public/sw.js`, which are no longer committed. `npm run dev` and
  `npm run deploy` build it for you (and `dev` rebuilds when you edit `web/` or `shared/`); after a
  fresh checkout, run one of those or `npm run build`. Installed copies refresh once because the
  service worker cache is now `instanews-v4`. ([#13](https://github.com/duytran/instanews/pull/13))
- `npm run deploy` runs `npm run typecheck` first and stops on a type error.
  ([#13](https://github.com/duytran/instanews/pull/13))
- The Worker's entry point is now `src/index.ts` (`main` in `wrangler.jsonc`), and the Worker is
  strict TypeScript. Behaviour is unchanged. ([#14](https://github.com/duytran/instanews/pull/14))
- Development now needs Node 22.18 or newer, since the tests are TypeScript run directly by Node.
  ([#13](https://github.com/duytran/instanews/pull/13), [#14](https://github.com/duytran/instanews/pull/14))
- The Worker's runtime settings were updated: `compatibility_date` 2025-11-01 → 2026-12-01 and `wrangler`
  4.171.1 → 4.172.1. After you deploy, tap the refresh button once and check that summaries and the Brief
  still come out: the summarising and Brief code could not be run locally against the new date, because
  `npm run dev` needs a Cloudflare login for Workers AI. ([#23](https://github.com/duytran/instanews/pull/23))

### Removed

- **Telegram.** The Brief is no longer sent to Telegram, and the `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`
  and `APP_URL` settings are no longer read. The code is easy to add back as a delivery option.
- The `FEEDS` list in `src/feeds.ts`: Sources now belong to Topics and are edited in the app.

### Internal

- Worker-level tests run against a real SQLite database with scripted AI replies and feeds. Development
  needed Node 22.13 or newer at that point. This setup was replaced by Vitest, below.
  ([#5](https://github.com/duytran/instanews/pull/5))
- Project specs, implementation plans and tickets live in `docs/` and on GitHub; GitHub is now the
  issue tracker. ([#5](https://github.com/duytran/instanews/pull/5))
- A design spec for moving to TypeScript, in four phases (TypeScript and esbuild, then Vitest, Hono and
  Zod), and ADR 0004 recording the decision to give the PWA a build step. Hono and Zod were dropped
  afterwards (ADR 0005, below).
  ([#9](https://github.com/duytran/instanews/pull/9), [#13](https://github.com/duytran/instanews/pull/13))
- The `Env` type for the Worker's bindings is generated by `npm run types` (rerun it after editing
  `wrangler.jsonc`); `npm run typecheck` checks the app, the Worker and the tests with no `any`.
  ([#14](https://github.com/duytran/instanews/pull/14))
- **Shared API types.** The shapes of an Article, a Brief, a Watch list entry and the replies of the
  digest, items, watch and run endpoints are defined once, and both the Worker and the app are typed
  from them, so renaming a field now fails the type check on both sides. The app sends a Watch entry's
  match phrases as a comma-separated string while the Worker's type said a list; the Worker already
  accepted both, so nothing changed at runtime, and the type now says so.
  ([#17](https://github.com/duytran/instanews/pull/17))
- **CI.** GitHub Actions runs `npm ci`, the type check, the tests and the build on every pull request
  and on pushes to `main`. ADR 0005 records dropping Hono and Zod from the plan, keeping Vitest, and
  skipping a linter or formatter. ([#22](https://github.com/duytran/instanews/pull/22))
- **Tests run on Vitest inside the Workers runtime**, against a real local D1 built from the files in `migrations/`
  applied, replacing `node:test` and the SQLite stand-in. Workers AI is still faked, since its binding
  is remote-only. `npm test` is now `vitest run`; test-only settings live in `wrangler.test.jsonc`.
  ([#24](https://github.com/duytran/instanews/pull/24))

### Fixed

- The Worker failed to start under `wrangler dev` because of a non-function export from its main
  file. This never reached a deployed version. ([#5](https://github.com/duytran/instanews/pull/5))
- `npm test` no longer fails when you have your own `.dev.vars`: the tests ignore it, so a real
  `ADMIN_TOKEN` can't turn the Watch list API tests into 401s.
  ([#25](https://github.com/duytran/instanews/pull/25))

## 2026-12-07

### Added

- First version: a morning security brief on Cloudflare's free plan. Reads RSS feeds from The Hacker
  News, BleepingComputer, Krebs on Security, SecurityWeek, Dark Reading, The Record and the Cloudflare
  Blog, plus CISA's Known Exploited Vulnerabilities list, and never fetches article pages.
- Workers AI writes a Summary, Severity and tags for each Article and a Brief with Act now and Worth
  knowing, ready at 06:00 local time.
- Installable mobile app with Brief and All news, filters (My stack, Critical / High, Exploited CVEs),
  earlier days, Share, offline reading, and a refresh button protected by an admin token.
- Optional Telegram message with the Brief.
