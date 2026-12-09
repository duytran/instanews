# 03: Watch list stored in D1, with an API

**What to build:** The Watch list becomes a list of entries, each with a name and one or more aliases (match phrases), stored in the database instead of the `WATCH_KEYWORDS` setting. Until the owner saves a list, one is built from `WATCH_KEYWORDS`. Collection flags an Article when any alias of an entry appears in its title or Excerpt as a whole word, ignoring case, and records the entry's name, so chips and the "My stack" filter show `Render`, not `render.com`. The Brief and the `/api/digest` response use entry names. The owner can read the list with `GET /api/watch` (public) and replace it with `PUT /api/watch` (admin token required): limits are at least 1 and at most 30 entries, at most 10 aliases each, names and aliases 1 to 40 characters, no commas, no duplicate names. A save re-checks Articles from the last 3 days. It can be tried with `curl`; the screen comes in ticket 04.

Spec: `docs/specs/2026-12-09-configurable-watch-list-design.md`. Plan: `docs/plans/2026-12-09-configurable-watch-list.md` (Tasks 1 to 4).

**Blocked by:** 01 (Worker-level test harness). Not formally blocked by 02, but both change the Worker's main file and the app's cache version, so run this after 02 to avoid merge conflicts.

**Status:** ready-for-agent

- [ ] A word like `php` does not match `phpunit` or `phishing`; an alias such as `nodejs` matches an entry named `Node.js`; the entry name is what gets stored and shown
- [ ] With no saved list, flags come from `WATCH_KEYWORDS`; after a save, the saved list is used and the variable is ignored
- [ ] `PUT /api/watch` without a valid token returns 401 and changes nothing; invalid input returns 400 with a clear message and keeps the old list; clearing the list entirely is rejected
- [ ] A successful save returns the saved entries and how many recent Articles changed their flag, and those Articles show the new flags
- [ ] `/api/digest` reports entry names as the watch list
- [ ] Re-matching 300 Articles against 11 entries takes no more than 6 ms; if it takes longer, stop and report the number to the owner for a design decision before continuing
- [ ] Applying the schema again on an existing database only adds the new table
- [ ] Unit tests cover matching edges, validation limits and seeding; Worker-level tests cover collection with a stored list, the API, auth and re-matching
