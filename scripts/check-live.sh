#!/usr/bin/env bash
# Checks, from outside, that the app at an address answers and that its writes need the admin token.
#
#   scripts/check-live.sh https://instanews.<your-subdomain>.workers.dev
#
# Needs only curl. Safe to run on the live app: every request is a read, or a write that must be refused.

set -u
base="${1:-}"
if [ -z "$base" ]; then
  echo "Usage: scripts/check-live.sh <address>   e.g. https://instanews.example.workers.dev" >&2
  exit 2
fi
base="${base%/}"

failures=0
pass() { printf '  ok    %s\n' "$1"; }
fail() { printf '  FAIL  %s\n' "$1"; failures=$((failures + 1)); }

status() { curl -s -o /dev/null -w '%{http_code}' --max-time 20 "$@"; }
body() { curl -s --max-time 20 "$@"; }

echo "Checking $base"

echo "The app answers:"
home="$(body "$base/")"
[ "$(status "$base/")" = "200" ] && pass "GET / answers 200" || fail "GET / does not answer 200"
case "$home" in *InstaNews*) pass "the page is the app" ;; *) fail "the page does not look like the app" ;; esac

topics="$(body "$base/api/topics")"
case "$topics" in *'"max_topics"'*) pass "GET /api/topics lists the Topics" ;; *) fail "GET /api/topics did not return Topics: ${topics:0:120}" ;; esac

digest="$(body "$base/api/digest")"
case "$digest" in *'"sections"'*) pass "GET /api/digest answers" ;; *) fail "GET /api/digest did not answer as expected: ${digest:0:120}" ;; esac

echo "Writes are refused without the admin token:"
[ "$(status -X PUT -H 'content-type: application/json' -d '{"topics":[]}' "$base/api/topics")" = "401" ] \
  && pass "PUT /api/topics with no token is refused (401)" || fail "PUT /api/topics with no token was not refused"
[ "$(status -X PUT -H 'content-type: application/json' -H 'authorization: Bearer not-the-token' -d '{"topics":[]}' "$base/api/topics")" = "401" ] \
  && pass "PUT /api/topics with a wrong token is refused (401)" || fail "PUT /api/topics with a wrong token was not refused"
[ "$(status -X POST "$base/api/run?phase=collect")" = "401" ] \
  && pass "POST /api/run with no token is refused (401)" || fail "POST /api/run with no token was not refused"

echo
if [ "$failures" -eq 0 ]; then
  echo "All checks passed."
else
  echo "$failures check(s) FAILED. Do not share the address until this is fixed."
  exit 1
fi
