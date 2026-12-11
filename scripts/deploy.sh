#!/usr/bin/env bash
# Puts the current `main` on the live app, with every step in order:
# check the code, check the Cloudflare account, back up the database, apply new migrations,
# deploy, set a missing secret, and check from outside that the app answers and its writes are locked.
#
#   scripts/deploy.sh [address] [--yes] [--dry-run] [--allow-branch]
#
#   address         the live address, e.g. https://instanews.<your-subdomain>.workers.dev
#                   (optional: by default it is read from Wrangler's deploy output)
#   --dry-run       do every check and list the migrations that would run, then stop.
#                   Changes nothing on Cloudflare and makes no backup.
#   --yes           do not ask before backing up, migrating and deploying
#   --allow-branch  deploy even when not on an up-to-date `main` (for an urgent fix; avoid it)
#
# First-time setup (creating the database) is in README.md, "Deploy". This script stops and points
# there if the database is missing. Why the steps are in this order: docs/adr/0007-deploy-script.md.

set -euo pipefail

DB=instanews
SECRETS=(ADMIN_TOKEN)

cd "$(dirname "$0")/.."

# For tests, WRANGLER can point at a stand-in for `npx wrangler`.
wr() { if [ -n "${WRANGLER:-}" ]; then "$WRANGLER" "$@"; else npx wrangler "$@"; fi; }

step() { printf '\n== %s\n' "$1"; }
ok() { printf '  ok    %s\n' "$1"; }
die() {
  printf '\n  STOP  %s\n' "$1" >&2
  shift
  for line in "$@"; do printf '        %s\n' "$line" >&2; done
  exit 1
}

usage() { sed -n '2,16p' "$0" | sed 's/^# \{0,1\}//'; }

address="" yes=0 dry_run=0 allow_branch=0
for arg in "$@"; do
  case "$arg" in
    --yes) yes=1 ;;
    --dry-run) dry_run=1 ;;
    --allow-branch) allow_branch=1 ;;
    -h | --help) usage; exit 0 ;;
    http://* | https://*) address="${arg%/}" ;;
    *) usage >&2; exit 2 ;;
  esac
done

confirm() {
  [ "$yes" -eq 1 ] && return 0
  [ -t 0 ] || die "Cannot ask for confirmation without a terminal." "Run it in a terminal, or add --yes."
  local answer
  read -r -p "$1 [y/N] " answer
  case "$answer" in y | Y | yes) return 0 ;; *) echo "Nothing changed. Stopped."; exit 1 ;; esac
}

log_dir=backups
stamp="$(date +%Y-%m-%d-%H%M%S)"
mkdir -p "$log_dir"
log="$log_dir/deploy-$stamp.log"
# Everything printed from here on is also kept in backups/ (ignored by git).
exec > >(tee -a "$log") 2>&1

# ---------------------------------------------------------------------------
step "1. The computer and the code"

node_ok="$(node -p 'const [a,b]=process.versions.node.split(".").map(Number); (a>22||(a===22&&b>=18))?1:0' 2>/dev/null || echo 0)"
[ "$node_ok" = 1 ] || die "Node 22.18 or newer is needed, this is $(node -v 2>/dev/null || echo 'no node')." "Run: nvm use"
ok "Node $(node -v)"

[ -z "$(git status --porcelain)" ] || die "There are uncommitted changes." "Commit or stash them first: only committed code should go live."
ok "no uncommitted changes"

branch="$(git rev-parse --abbrev-ref HEAD)"
git fetch -q origin main || die "Could not reach GitHub to compare with origin/main."
if [ "$branch" = main ] && [ "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)" ]; then
  ok "on main, same as GitHub ($(git rev-parse --short HEAD))"
elif [ "$allow_branch" -eq 1 ]; then
  echo "  WARN  deploying $branch ($(git rev-parse --short HEAD)), not an up-to-date main (--allow-branch)"
else
  die "Not on an up-to-date main (on $branch)." "Run: git checkout main && git pull" "To deploy this branch anyway, add --allow-branch."
fi

npm ci --no-audit --no-fund
npm run check
ok "npm run check passed"

# ---------------------------------------------------------------------------
step "2. The Cloudflare account"

if grep -q 'REPLACE_WITH_YOUR_D1_ID' wrangler.jsonc; then
  die "wrangler.jsonc still has the placeholder database_id." "First-time setup: README.md, \"Deploy\" (npx wrangler d1 create $DB, then paste the id)."
fi
ok "wrangler.jsonc has a database id"

who="$(wr whoami 2>&1)" && ! grep -q "not authenticated" <<<"$who" \
  || die "Not signed in to Cloudflare." "Run: npx wrangler login"
ok "signed in to Cloudflare"

wr d1 info "$DB" >/dev/null 2>&1 \
  || die "The database '$DB' was not found on this account." "First-time setup: README.md, \"Deploy\" (npx wrangler d1 create $DB)."
ok "database $DB exists"

# `secret list` fails before the first deploy; then every secret counts as missing.
secret_list="$(wr secret list --format json 2>/dev/null || true)"
missing_secrets=()
for name in "${SECRETS[@]}"; do
  if grep -q "\"name\": *\"$name\"" <<<"$secret_list"; then ok "secret $name is set"; else missing_secrets+=("$name"); fi
done
[ "${#missing_secrets[@]}" -eq 0 ] || echo "  WARN  not set yet: ${missing_secrets[*]} (set after the deploy, step 7)"

# ---------------------------------------------------------------------------
step "3. Migrations waiting to be applied"

list_out="$(wr d1 migrations list "$DB" --remote </dev/null 2>&1)" || { echo "$list_out"; die "Could not list the migrations."; }
pending=()
while IFS= read -r name; do pending+=("$name"); done < <(grep -oE '[0-9]{4}_[A-Za-z0-9_-]+\.sql' <<<"$list_out" || true)
if [ "${#pending[@]}" -eq 0 ]; then
  ok "none: the database is up to date"
else
  for name in "${pending[@]}"; do echo "  new   $name"; done
fi

if [ "$dry_run" -eq 1 ]; then
  printf '\nDry run: every check passed. Nothing was backed up, migrated or deployed.\n'
  exit 0
fi

echo
echo "About to: back up $DB, apply ${#pending[@]} migration(s), and deploy $(git rev-parse --short HEAD)."
confirm "Go ahead?"

# ---------------------------------------------------------------------------
step "4. Back up the database"

backup="$log_dir/before-deploy-$stamp.sql"
wr d1 export "$DB" --remote --output="$backup" </dev/null || die "The backup failed. Nothing was changed."
[ -s "$backup" ] || die "The backup file $backup is empty. Nothing was changed."
ok "backup: $backup ($(wc -c <"$backup" | tr -d ' ') bytes)"

tt_out="$(wr d1 time-travel info "$DB" --json </dev/null 2>/dev/null || true)"
bookmark="$(grep -oE '"bookmark": *"[^"]+"' <<<"$tt_out" | head -1 | sed -E 's/.*"([^"]+)"$/\1/' || true)"
if [ -n "$bookmark" ]; then ok "restore point (bookmark): $bookmark"; else echo "  WARN  could not read the restore point; the backup file is still there"; fi

# ---------------------------------------------------------------------------
step "5. Apply the migrations (before the code that needs them)"

if [ "${#pending[@]}" -eq 0 ]; then
  ok "nothing to apply"
else
  # stdin is not a terminal, so Wrangler does not ask again: we asked above.
  wr d1 migrations apply "$DB" --remote </dev/null \
    || die "A migration failed. The code was NOT deployed; the live app still runs the old code." \
      "Read the message above. To go back: npx wrangler d1 time-travel restore $DB --bookmark=${bookmark:-<bookmark>}"
  after="$(wr d1 migrations list "$DB" --remote </dev/null 2>&1)"
  if grep -qE '[0-9]{4}_[A-Za-z0-9_-]+\.sql' <<<"$after"; then
    echo "$after"
    die "Some migrations are still waiting after the apply. The code was NOT deployed."
  fi
  ok "applied ${#pending[@]} migration(s); none left"
fi

# ---------------------------------------------------------------------------
step "6. Build and deploy"

# Wrangler runs the app build (the "build" command in wrangler.jsonc) before it deploys.
deploy_out="$(wr deploy </dev/null 2>&1)" || {
  echo "$deploy_out"
  die "The deploy failed. Migrations (if any) are applied, the old code is still live." "Fix the problem and run this script again; applied migrations are skipped."
}
echo "$deploy_out"
found="$(grep -oE 'https://[A-Za-z0-9.-]+\.workers\.dev' <<<"$deploy_out" | head -1 || true)"
address="${address:-$found}"
ok "deployed$([ -n "$address" ] && echo " to $address")"

# ---------------------------------------------------------------------------
step "7. Secrets"

for name in "${missing_secrets[@]+"${missing_secrets[@]}"}"; do
  [ -t 0 ] || die "$name is not set, and it must be typed in a terminal." "Run: npx wrangler secret put $name"
  echo "Choose the $name: a long phrase you can type on your phone (the app asks for it once to refresh or edit Topics)."
  # Wrangler refuses to ask for a secret itself here, because this script's output is also copied into
  # the log file. So the value is read here (hidden) and handed to Wrangler on its standard input.
  read -r -s -p "  Enter $name: " value; echo
  [ -n "$value" ] || die "No $name was typed." "Run: npx wrangler secret put $name"
  read -r -s -p "  Repeat to confirm: " again; echo
  [ "$value" = "$again" ] || die "The two entries did not match, so $name was not set." "Run: npx wrangler secret put $name"
  printf '%s' "$value" | wr secret put "$name" >/dev/null || die "Could not set $name." "Run: npx wrangler secret put $name"
  value="" again=""
  ok "$name set"
done
[ "${#missing_secrets[@]}" -gt 0 ] || ok "all secrets were already set"

# ---------------------------------------------------------------------------
step "8. Check from outside that the app answers and its writes are locked"

if [ -z "$address" ]; then
  echo "  WARN  the address is unknown; run: scripts/check-live.sh https://instanews.<your-subdomain>.workers.dev"
else
  scripts/check-live.sh "$address" || die "The live check failed." "See README.md, \"Deploy\", and the log: $log"
fi

# ---------------------------------------------------------------------------
cat <<DONE

Done. $(git rev-parse --short HEAD) is live${address:+ at $address}.
  Backup:     $backup
  Restore:    npx wrangler d1 time-travel restore $DB --bookmark=${bookmark:-<see the backup>}
  Old code:   npx wrangler rollback   (only if no migration ran, or the old code works with the new tables)
  This log:   $log
DONE
