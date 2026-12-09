# Changelog

All notable changes to InstaNews are listed here, newest first. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/). There are no version numbers yet, so
releases are dated; user-visible changes go under **Unreleased** until they are deployed.

## Unreleased

### Added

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

- Existing deployments must run `npm run db:init` once to create the new `watch_entries` table.
  ([#7](https://github.com/duytran/instanews/pull/7))
- The Watch list no longer comes from `WATCH_KEYWORDS` once you have saved a list in the app.
  ([#7](https://github.com/duytran/instanews/pull/7))

### Internal

- Worker-level tests run against a real SQLite database with scripted AI replies and feeds. Development
  now needs Node 22.13 or newer. ([#5](https://github.com/duytran/instanews/pull/5))
- Project specs, implementation plans and tickets live in `docs/` and on GitHub; GitHub is now the
  issue tracker. ([#5](https://github.com/duytran/instanews/pull/5))

### Fixed

- The Worker failed to start under `wrangler dev` because of a non-function export from its main
  file. This never reached a deployed version. ([#5](https://github.com/duytran/instanews/pull/5))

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
