#!/usr/bin/env bash
# Tries scripts/deploy.sh and scripts/check-live.sh without touching Cloudflare: Wrangler and npm are
# stand-ins that write down what they were asked to do, and a tiny local web server plays the live app.
#
#   scripts/test-deploy.sh
#
# Runs in a throwaway git repository. Takes a few seconds. Not part of `npm run check`.

set -u
here="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
stop_server() { [ -z "${server_pid:-}" ] || kill "$server_pid" 2>/dev/null; server_pid=""; }
trap 'stop_server; rm -rf "$tmp"' EXIT
failures=0
pass() { printf '  ok    %s\n' "$1"; }
fail() { printf '  FAIL  %s\n' "$1"; failures=$((failures + 1)); }

# --- the throwaway repository: its own "origin", so `git fetch origin main` sees its own main -------
git init -q -b main "$tmp/work"
mkdir "$tmp/work/scripts"
cp "$here/scripts/deploy.sh" "$here/scripts/check-live.sh" "$tmp/work/scripts/"
printf '{ "name": "instanews", "d1_databases": [{ "binding": "DB", "database_id": "abc-123" }] }\n' >"$tmp/work/wrangler.jsonc"
printf 'backups/\n' >"$tmp/work/.gitignore"
git -C "$tmp/work" add -A
git -C "$tmp/work" -c user.name=t -c user.email=t@t commit -q -m init
git -C "$tmp/work" remote add origin "$tmp/work"

# --- stand-ins ----------------------------------------------------------------------------------
mkdir "$tmp/bin"
cat >"$tmp/bin/npm" <<'NPM'
#!/usr/bin/env bash
echo "npm $*" >>"$CALLS"
[ "${FAIL_CHECK:-0}" = 1 ] && [ "$1" = run ] && exit 1
exit 0
NPM
cat >"$tmp/bin/wrangler" <<'WR'
#!/usr/bin/env bash
echo "wrangler $*" >>"$CALLS"
case "$1 $2" in
  "whoami "*) echo "You are logged in" ;;
  "d1 info") ;;
  "secret list") echo "${SECRETS_JSON:-[{\"name\": \"ADMIN_TOKEN\"}]}" ;;
  "d1 migrations")
    if [ "$3" = list ]; then
      [ -f "$STATE" ] && printf 'Migrations to be applied:\n│ 0000_initial.sql │\n│ 0001_topics.sql │\n' || echo "✅ No migrations to apply!"
    else
      [ "${FAIL_MIGRATION:-0}" = 1 ] && { echo "migration failed" >&2; exit 1; }
      rm -f "$STATE"
    fi ;;
  "secret put") cat >"$SECRET_OUT" ;;
  "d1 export") for a in "$@"; do case "$a" in --output=*) echo "-- dump" >"${a#--output=}" ;; esac; done ;;
  "d1 time-travel") echo '{"bookmark": "00000085-bookmark"}' ;;
  "deploy "*|"deploy ") echo "Deployed instanews: https://instanews.test.workers.dev" ;;
  *) ;;
esac
exit 0
WR
chmod +x "$tmp/bin/npm" "$tmp/bin/wrangler"

cat >"$tmp/server.py" <<'PY'
import http.server, os, sys
bad = os.environ.get("BAD") == "1"
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def send(self, code, body=b"{}"):
        self.send_response(code); self.send_header("content-type", "text/html"); self.end_headers(); self.wfile.write(body)
    def do_GET(self):
        if self.path == "/": self.send(200, b"<html>InstaNews</html>")
        elif self.path == "/api/topics": self.send(200, b'{"topics":[],"max_topics":5}')
        elif self.path == "/api/digest": self.send(200, b'{"digest":null,"sections":[],"days":[],"watch":[]}')
        else: self.send(404)
    def do_PUT(self): self.send(200 if bad else 401)
    def do_POST(self): self.send(200 if bad else 401)
srv = http.server.HTTPServer(("127.0.0.1", 0), H)
open(sys.argv[1], "w").write(str(srv.server_address[1]))
srv.serve_forever()
PY
start_server() { # $1 = 1 for a server that fails the protection checks
  stop_server; rm -f "$tmp/port"
  BAD="$1" python3 "$tmp/server.py" "$tmp/port" & server_pid=$!
  for _ in $(seq 50); do [ -s "$tmp/port" ] && break; sleep 0.1; done
  address="http://127.0.0.1:$(cat "$tmp/port")"
}

export CALLS="$tmp/calls" STATE="$tmp/pending" SECRET_OUT="$tmp/secret" WRANGLER="$tmp/bin/wrangler" PATH="$tmp/bin:$PATH"
# deploy [flags...]: runs the script in the throwaway repo with no terminal, fresh call log and pending migrations.
deploy() { : >"$CALLS"; touch "$STATE"; (cd "$tmp/work" && scripts/deploy.sh "$@") >"$tmp/out" 2>&1 </dev/null; }
called() { grep -q -- "$1" "$CALLS"; }
order() { # every pattern must appear, in the order given
  local last=0 n
  for p in "$@"; do n="$(grep -n -- "$p" "$CALLS" | head -1 | cut -d: -f1)"; [ -n "$n" ] && [ "$n" -gt "$last" ] || return 1; last="$n"; done
}

start_server 0

echo "A full run does every step in order:"
deploy --yes "$address"; code=$?
[ "$code" = 0 ] && grep -q "All checks passed" "$tmp/out" && pass "deploys and the live check passes" || { fail "exit $code"; tail -12 "$tmp/out"; }
order "npm ci" "npm run check" "whoami" "d1 info" "migrations list" "d1 export" "migrations apply" "wrangler deploy" \
  && pass "check, account, list, backup, migrate, deploy" || fail "wrong order: $(tr '\n' ';' <"$CALLS")"
grep -q "restore point (bookmark): 00000085-bookmark" "$tmp/out" && pass "the restore point is shown" || fail "no restore point"
ls "$tmp/work/backups"/before-deploy-*.sql >/dev/null 2>&1 && pass "the backup file is kept in backups/" || fail "no backup file"

echo "It asks first:"
deploy "$address"; code=$?
[ "$code" != 0 ] && ! called "d1 export" && pass "without --yes and without a terminal it stops before the backup" || fail "ran without being asked"

echo "--dry-run changes nothing:"
deploy --dry-run; code=$?
[ "$code" = 0 ] && ! called "d1 export" && ! called "migrations apply" && ! called "deploy" && grep -q "new   0001_topics.sql" "$tmp/out" \
  && pass "lists the migrations, makes no backup, applies nothing, deploys nothing" || { fail "dry run did something"; cat "$CALLS"; }

echo "A failing migration stops before the code goes live:"
FAIL_MIGRATION=1 deploy --yes "$address"; code=$?
[ "$code" != 0 ] && called "d1 export" && ! called "wrangler deploy" && grep -q "NOT deployed" "$tmp/out" \
  && pass "stops, says the code was not deployed, and the backup was already made" || { fail "went on to deploy"; cat "$CALLS"; }

echo "A database that is already up to date applies nothing:"
: >"$CALLS"; rm -f "$STATE"
(cd "$tmp/work" && scripts/deploy.sh --yes "$address") >"$tmp/out" 2>&1 </dev/null; code=$?
[ "$code" = 0 ] && ! called "migrations apply" && called "wrangler deploy" && pass "no migration step, still deploys" || fail "unexpected"

echo "Refusals before anything changes:"
FAIL_CHECK=1 deploy --yes "$address"; code=$?
[ "$code" != 0 ] && ! called "d1 export" && pass "a failing npm run check stops the run" || fail "went on after a failed check"
echo dirty >"$tmp/work/dirty.txt"
deploy --yes "$address"; code=$?
[ "$code" != 0 ] && grep -q "uncommitted changes" "$tmp/out" && pass "uncommitted changes stop the run" || fail "deployed with a dirty tree"
rm "$tmp/work/dirty.txt"
git -C "$tmp/work" checkout -q -b feature
deploy --yes "$address"; code=$?
[ "$code" != 0 ] && grep -q "Not on an up-to-date main" "$tmp/out" && pass "a branch other than main stops the run" || fail "deployed from a branch"
deploy --yes --allow-branch "$address"; code=$?
[ "$code" = 0 ] && grep -q "WARN  deploying feature" "$tmp/out" && pass "--allow-branch deploys, with a warning" || fail "--allow-branch did not work"
git -C "$tmp/work" checkout -q main
sed -i 's/abc-123/REPLACE_WITH_YOUR_D1_ID/' "$tmp/work/wrangler.jsonc"
git -C "$tmp/work" -c user.name=t -c user.email=t@t commit -qam placeholder
deploy --yes "$address"; code=$?
[ "$code" != 0 ] && grep -q "placeholder database_id" "$tmp/out" && pass "a missing database id points at the setup steps" || fail "no pointer to setup"

echo "A missing secret needs a terminal:"
sed -i 's/REPLACE_WITH_YOUR_D1_ID/abc-123/' "$tmp/work/wrangler.jsonc"
git -C "$tmp/work" -c user.name=t -c user.email=t@t commit -qam id
SECRETS_JSON='[]' deploy --yes "$address"; code=$?
[ "$code" != 0 ] && called "wrangler deploy" && grep -q "must be typed in a terminal" "$tmp/out" && pass "deploys, then asks for ADMIN_TOKEN and stops without a terminal" || fail "unexpected"

# deploy_typing FIRST SECOND: runs the script in a pseudo-terminal and types the two secret entries.
deploy_typing() {
  : >"$CALLS"; touch "$STATE"; rm -f "$SECRET_OUT"
  WORK="$tmp/work" ADDR="$address" FIRST="$1" SECOND="$2" OUT="$tmp/out" SECRETS_JSON='[]' python3 - <<'PY'
import os, pty, select
pid, fd = pty.fork()
if pid == 0:
    os.chdir(os.environ["WORK"])
    os.execv("scripts/deploy.sh", ["scripts/deploy.sh", "--yes", os.environ["ADDR"]])
buf, sent = b"", 0
answers = [os.environ["FIRST"], os.environ["SECOND"]]
prompts = [b"Enter ADMIN_TOKEN: ", b"Repeat to confirm: "]
while True:
    ready, _, _ = select.select([fd], [], [], 60)
    if not ready: break
    try: data = os.read(fd, 4096)
    except OSError: break
    if not data: break
    buf += data
    if sent < 2 and buf.count(prompts[sent]) > 0 and buf.rstrip().endswith(prompts[sent].rstrip()):
        os.write(fd, (answers[sent] + "\n").encode()); sent += 1
_, status = os.waitpid(pid, 0)
open(os.environ["OUT"], "wb").write(buf)
raise SystemExit(os.waitstatus_to_exitcode(status))
PY
}

echo "A missing secret is typed in a terminal and handed to Wrangler:"
deploy_typing "s3cret phrase" "s3cret phrase"; code=$?
[ "$code" = 0 ] && [ "$(cat "$SECRET_OUT" 2>/dev/null)" = "s3cret phrase" ] && pass "ADMIN_TOKEN reaches Wrangler on its standard input" || { fail "the secret was not set (exit $code)"; tail -8 "$tmp/out"; }
grep -q "s3cret" "$tmp/out" && fail "the typed secret was echoed to the terminal or the log" || pass "the typed secret is never printed"
deploy_typing "one" "two"; code=$?
[ "$code" != 0 ] && [ ! -e "$SECRET_OUT" ] && grep -q "did not match" "$tmp/out" && pass "two different entries set nothing" || fail "mismatched entries were accepted"

echo "The live check fails when writes are not locked:"
start_server 1
deploy --yes "$address"; code=$?
[ "$code" != 0 ] && grep -q "FAIL  PUT /api/topics with no token was not refused" "$tmp/out" && pass "an open write route fails the run" || fail "an unlocked app passed"

echo
if [ "$failures" -eq 0 ]; then echo "All deploy-script checks passed."; else echo "$failures check(s) FAILED."; exit 1; fi
