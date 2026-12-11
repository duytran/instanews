# Deploy from GitHub with a manual workflow and an approval

ADR 0007 kept the Cloudflare login on the owner's computer and rejected deploying from GitHub. The owner
now wants to deploy from GitHub, so that an update does not need a signed-in computer.

So there is a workflow, `.github/workflows/deploy.yml`, that runs the same `scripts/deploy.sh --yes`. It is
started by hand (`workflow_dispatch`; a `dry_run` input defaults to on), refuses any branch but `main`, and
waits for a reviewer to approve the `production` environment. The Cloudflare token and account id are secrets
of that environment only, and the environment accepts deployments from `main` only. The script's own steps
(checks, migrations before code, deploy, live check) are unchanged, so a deploy behaves the same wherever it
runs.

Rejected: deploying automatically on every merge to `main` (a migration would run the moment a PR is merged,
with nobody looking; still rejected from ADR 0007); a second copy of the deploy steps written as workflow
steps (they would drift from the script).

## Consequences

- **A Cloudflare token now lives in GitHub.** The token needs Workers and D1 edit rights. D1 permission is
  account-wide, so the same token could change or delete bakeryshop's database. Mitigation: the token is an
  environment secret, only `main` can use it, and a reviewer must approve each run. Unmitigated: anyone who
  can merge to `main` and approve can use it. Reducing the blast radius completely would take a separate
  Cloudflare account for InstaNews.
- **The repository is public, so logs are public.** Nothing from the database is uploaded as an artifact,
  and the script keeps the account email and id out of the log. The pre-deploy backup file therefore stays
  on the runner and is discarded; the restore points are Cloudflare Time Travel (7 days on the free plan)
  and the bookmark printed in the log. A deploy from a computer still keeps a backup file in `backups/`.
- **With one collaborator the reviewer is the owner.** The approval is a deliberate pause, not a second pair
  of eyes. Turn on "Prevent self-review" if a second person ever deploys.
- `ADMIN_TOKEN` is never stored in GitHub. It is set once by hand, and the script fails after deploying if
  it is missing.
- The workflow has not been run on GitHub yet. The first run should be a dry run.
