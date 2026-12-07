# Morning security brief

Status: ready-for-agent

## Problem Statement

I run a website and need to keep up with security news every day so I can patch and protect it in
time. Reading many news sites each morning is slow, and when I try to let an AI read those sites
for me, most of them block it with bot protection. I want the important news collected, explained
in plain language and ranked by how much it matters to *my* site, ready on my phone when I wake up,
without paying anything to run it.

## Solution

A personal app on Cloudflare's free plan. Every morning a Morning run reads each Source's feed
(feeds are published for machines and are not blocked), adds the latest Exploited CVEs from CISA,
has Workers AI write a Summary and Severity for every new Article, and marks Watch matches against
my Watch list. At 06:00 local time it writes a Brief with two parts, Act now and Worth knowing.
I read it in an installable mobile web app that also works offline, can browse and filter all
Articles, Share any of them, and can optionally receive the Brief as a Telegram message.

## User Stories

1. As a website owner, I want a Brief ready at 06:00 local time every day, so that I can check what matters before work.
2. As a website owner, I want the Brief split into Act now and Worth knowing, so that I see what needs action first.
3. As a website owner, I want Act now to say "Nothing urgent" on quiet days, so that I know I can skip patching without reading everything.
4. As a website owner, I want news gathered from feeds rather than article pages, so that bot protection on news sites does not stop collection.
5. As a website owner, I want news from several Sources (The Hacker News, BleepingComputer, Krebs on Security, SecurityWeek, Dark Reading, The Record, the Cloudflare Blog), so that I don't miss a story covered by only one of them.
6. As a website owner, I want the newest Exploited CVEs from CISA included, so that I know which vulnerabilities attackers are using right now.
7. As a website owner, I want each Exploited CVE to show the required action and due date, so that I know what to do and how fast.
8. As a website owner, I want each Exploited CVE linked to ransomware use flagged, so that I treat it as more urgent.
9. As a website owner, I want every Article to have a one or two sentence Summary in plain English, so that I understand it without opening the page.
10. As a website owner, I want every Article rated critical, high, medium, low or info, so that I can scan by urgency.
11. As a website owner, I want up to three short tags on each Article, so that I can recognise the topic at a glance.
12. As a website owner, I want to set a Watch list of the software my site runs, so that news about my stack stands out.
13. As a website owner, I want Watch matches to require a whole-word match, so that "php" does not match "phishing".
14. As a website owner, I want Watch matches flagged and listed first, so that I never miss news about my own stack.
15. As a website owner, I want Watch matches and critical Articles to drive Act now, so that the Brief reflects my real risk.
16. As a website owner, I want to install the app on my phone's home screen, so that it opens like a normal app.
17. As a website owner, I want the app to show the last loaded Brief and Articles when I am offline, so that I can read on the go.
18. As a website owner, I want to browse all recent Articles, so that I can read beyond the Brief.
19. As a website owner, I want to filter Articles by Watch matches, by critical/high Severity, and by Exploited CVEs, so that I can narrow down fast.
20. As a website owner, I want to open earlier days' Briefs, so that I can catch up after missing a morning.
21. As a website owner, I want each Article to show its Source and how long ago it was published, so that I can judge credibility and freshness.
22. As a website owner, I want to tap an Article title to open the original page, so that I can read the full story when needed.
23. As a website owner, I want to Share an Article or the whole Brief via my phone's share sheet, so that I can pass it on to my team or social media.
24. As a website owner, I want Share to copy to the clipboard when the share sheet is unavailable, so that it still works on desktop.
25. As a website owner, I want to trigger a Morning run on demand from the app, so that I can fill it right after setup or check breaking news.
26. As a website owner, I want the on-demand run protected by a secret token, so that strangers cannot burn my free AI quota.
27. As a website owner, I want to see progress per Source during an on-demand run, so that I know it is working and which Source failed.
28. As a website owner, I want one failing Source not to stop the rest, so that I still get a Brief on a bad day.
29. As a website owner, I want a Summary built from the Excerpt when the AI fails, so that every Article still has readable text.
30. As a website owner, I want a Brief made from Article titles when the AI fails, so that I still get something useful.
31. As a website owner, I want the same Article never stored twice, so that repeated runs don't create duplicates.
32. As a website owner, I want Articles older than three days ignored on collection, so that the Brief stays about current news.
33. As a website owner, I want Articles deleted after 30 days, so that storage stays small and free.
34. As a website owner, I want the optional Telegram message sent at 06:00 with the Brief and a link to the app, so that it reaches me as a push notification.
35. As a website owner, I want the whole service to stay inside Cloudflare's free plan, so that it costs nothing.
36. As a website owner, I want to change Sources, Watch list, time zone, AI model and schedule from configuration, so that I can adapt it without rewriting code.
37. As a website owner, I want the app to follow my phone's light or dark theme, so that it is comfortable to read early in the morning.

## Implementation Decisions

- **One Cloudflare Worker** does everything: serves the PWA's static files, answers the API, and runs the scheduled Morning run. Storage is a D1 database with two tables: Articles (unique by link) and Briefs (one per local day). AI is Workers AI through its binding.
- **Feeds only** (ADR 0001). Sources are a configured list of RSS/Atom feed URLs. A small built-in parser handles RSS and Atom, decodes entities, and strips HTML from the Excerpt, capped at 1,500 characters.
- **Exploited CVEs** come from CISA's KEV JSON. Because it is ~2 MB and listed newest first, only the first ~120 KB is read and each entry is parsed on its own (ADR 0003).
- **Morning run is split into steps** to fit the free plan's 10 ms CPU limit (ADR 0003). Step N (0..7) collects Source N and then summarizes pending Articles; the last step writes the Brief. Cron: every 5 minutes 22:00–22:55 UTC runs one step each (extra ticks only summarize leftovers); 23:00 UTC (06:00 at UTC+7) writes the Brief and sends Telegram.
- **Summaries are written in batches** of 6 Articles per AI call, at most 18 Articles per step, Watch matches first. The AI replies with a JSON array; if it's broken, each object is parsed on its own, the call is retried once, and the best reply wins. Missing entries fall back to the first sentence of the Excerpt with Severity info.
- **The Brief** is written from Articles of the last 30 hours, sorted Watch matches first, then by Severity, at most 45 lines into the AI. Labels the model copies from its input are stripped afterwards.
- **API contract** (JSON):
  - `GET /api/digest[?day=YYYY-MM-DD]` → the latest or requested Brief, the last 14 days available, and the Watch list.
  - `GET /api/items[?day=YYYY-MM-DD]` → up to 200 Articles for that day's window (default: last 48 hours).
  - `POST /api/run?step=N` with `Authorization: Bearer <ADMIN_TOKEN>` → runs one step, returns counts and `next` step (null when done) and `total`. The PWA loops through steps.
- **Reading is public, running is protected.** Anyone with the URL can read the Brief and Articles; only the token holder can start a run.
- **PWA**: plain HTML/CSS/JS with no build step; a service worker caches the app shell and the last API replies for offline reading. The admin token is kept in the browser's local storage after first use.
- **Configuration** lives in Worker vars: time zone offset, AI model, Watch list, summaries per step, app URL. Secrets: admin token, optional Telegram bot token and chat id.

## Testing Decisions

- A good test drives the system from the outside and checks what the owner would see (stored Articles, the Brief, API replies), not how modules talk to each other. Internals must be free to change without breaking tests.
- **Main seam: the Worker itself.** Tests call one Morning run step and the API routes with fake feed responses, a fake AI that returns scripted replies (including broken JSON), and a real local D1 database. This covers collection, de-duplication, Watch matching, AI fallbacks, the Brief, and the run token check in one place.
- **Small pure seams kept**: feed parsing, Exploited CVE parsing, Watch matching, AI-reply salvage and Brief clean-up already have unit tests (`node --test`), which are prior art for style.
- The Worker-level tests are not written yet; they are the next piece of work under this spec.

## Out of Scope

- Reading or scraping full article pages.
- Automatically posting to social networks, Facebook pages, X or chat channels; Share is manual from the phone.
- Multiple users, accounts, or per-user Watch lists.
- Web push notifications from the PWA (Telegram covers push).
- Non-security news and Vietnamese-language summaries (possible later).
- Real-time alerts during the day; the service runs once each morning plus on demand.

## Further Notes

- Feeds were confirmed reachable from a home connection; they have not yet been confirmed from Cloudflare's servers, which some sites treat more strictly. The first deployed run will show it per Source.
- The code still uses older names for two glossary terms: "item" for Article and "digest" for Brief (database tables, API paths). Renaming is optional and would change the API paths.
- Free-tier headroom: a typical day uses a few hundred of the 10,000 daily AI neurons.
