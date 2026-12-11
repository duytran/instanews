# Deploy with `scripts/deploy.sh`, from a computer, migrations before code

Updating the live app used to be a handful of hand-typed commands (`db:migrate`, `db:init`, `deploy`), and
the order mattered: code that needs a new column breaks screens if it goes live before the migration. The
commands also differed for a new and an existing database, and running the wrong one failed halfway.
`projects/bakeryshop` solved the same problem with one script (its DDR-0017); this copies that design.

So the live app is updated only by `scripts/deploy.sh`, run on a computer that is signed in to Cloudflare.
In order it: refuses unless on `main` equal to `origin/main` with a clean tree; runs `npm ci` and
`npm run check`; checks the Wrangler login, the database and the `ADMIN_TOKEN` secret; lists pending
migrations; asks once; exports the database to `backups/` and notes the time-travel bookmark; applies the
migrations and checks none are left; deploys (Wrangler runs the app build first); sets a missing
`ADMIN_TOKEN`; and runs `scripts/check-live.sh` on the address. `--dry-run` stops before anything changes.

Database changes are numbered files in `migrations/`, applied by `wrangler d1 migrations apply`, which
records them in a `d1_migrations` table. The tests build their database from the same files, so there is no
second copy of the schema (`schema.sql` was removed). Creating the database stays a manual first step.

Rejected: deploy from GitHub Actions on merge (needs a Cloudflare token stored in GitHub that can change
and delete the database; migrations would run unwatched and with no local backup); keep `schema.sql` plus a
one-off `ALTER` file (the script would have to detect which kind of database it faces, and a fresh database
that ran the `ALTER` file failed); a `deploy` npm script that chains migrate and deploy (right order, but no
backup, no branch check).

## Consequences

- Never edit a migration that has been deployed; add the next number. A migration must stay safe for the
  code that is live before it, since the new code goes live a moment after.
- A deploy that fails after a migration leaves the new tables under the old code. Re-running the script
  skips applied migrations; `wrangler rollback` is only safe if the old code works with the new tables.
- Every deploy runs `npm ci` and the full checks (a minute or two) and makes a backup file. Accepted:
  deploys are rare and the backup is the point.
- `scripts/test-deploy.sh` runs the script against stand-ins for Wrangler and npm and a fake live app. It is
  not part of `npm run check`. The script has not yet been run against the real Cloudflare account: the
  owner's first `scripts/deploy.sh --dry-run` is that test.
- Update `scripts/deploy.sh` in the same change as anything it checks (the database name, a new secret).
- **Amended 2026-12-11 (ADR 0008):** the script may also be run by a manual GitHub workflow. Deploying
  automatically on every merge is still rejected.
