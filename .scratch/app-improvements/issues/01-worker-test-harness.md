# 01: Worker-level test harness

**What to build:** Make the Worker testable from the outside, the way the main spec's "Testing Decisions" ask: a test can run a Morning run step and call API routes against a real SQLite database (the engine D1 uses), with scripted fake AI replies and fake feed responses. Prove it with the first Worker-level tests: the Brief step stores a Brief for recent summarized Articles, and the read API returns it. Existing behaviour must not change; this is a prefactor, so nothing is different for the owner.

Reference: `docs/plans/2026-12-09-tappable-brief.md` (Task 3 builds the helper; this ticket extracts that part so both features can use it). Needs a Node version with built-in SQLite (22.13 or newer); record that in the project's engine requirement.

**Blocked by:** None (can start immediately).

**Status:** resolved

- [x] A test can build a fake Worker environment with a real database that has the project's schema applied, scripted AI replies, and the usual variables and admin token
- [x] A test can run the Brief step and see the stored Brief and the returned result
- [x] A test can call the read API for the latest Brief through the Worker's entry point
- [x] The step number that writes the Brief is available to tests without hard-coding the number of sources
- [x] `npm test` runs all tests with no SQLite experimental warning, and all earlier tests still pass
- [x] The Node version requirement is recorded in the project's package settings

## Answer

Added `test/helpers/env.js` (`makeEnv`, real SQLite via `node:sqlite` with `schema.sql` applied, scripted AI, admin token) and `test/worker.test.js` (Brief step stores a Brief, empty-day Brief, `/api/digest` read, 401 on `/api/run` without a token). `DIGEST_STEP` is exported from the Worker; `package.json` has the Node >=22.13 engine and the test script silences the SQLite experimental warning. 11 of 11 tests pass.
