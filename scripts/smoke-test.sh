#!/usr/bin/env bash
# Post-deploy smoke test. Usage: scripts/smoke-test.sh https://profile-web-dev.example.workers.dev
# Checks the site is up, security headers are present and the API (through the
# frontend's service binding to the backend) is healthy.
set -euo pipefail

SITE_URL="${1:?usage: smoke-test.sh <site-url>}"
SITE_URL="${SITE_URL%/}"
ATTEMPTS=6

fetch_status() { curl -sS -o /dev/null -w '%{http_code}' --max-time 10 "$1" || echo 000; }

echo "Smoke testing ${SITE_URL}"

# 1. Health endpoint (retry: new deployments take a few seconds to propagate).
for i in $(seq 1 "$ATTEMPTS"); do
  body="$(curl -sS --max-time 10 "${SITE_URL}/api/health" || true)"
  if grep -q '"status":"ok"' <<<"$body"; then
    echo "✓ /api/health: $body"
    break
  fi
  if [ "$i" -eq "$ATTEMPTS" ]; then
    code="$(fetch_status "${SITE_URL}/api/health")"
    if [ "$code" = "404" ] && [[ "${GITHUB_REPOSITORY:-}" == *-backend ]]; then
      # Backend deployed before its frontend exists (first-ever deploy).
      echo "::warning::Frontend at ${SITE_URL} not deployed yet — skipping smoke test for the backend."
      exit 0
    fi
    echo "::error::/api/health did not report ok after ${ATTEMPTS} attempts (HTTP ${code}): ${body}"
    exit 1
  fi
  sleep 5
done

# 2. Home page + security headers (frontend).
headers="$(curl -sS -D - -o /dev/null --max-time 10 "${SITE_URL}/")"
for h in "content-security-policy" "strict-transport-security" "x-content-type-options" "x-frame-options" "referrer-policy"; do
  if ! grep -qi "^${h}:" <<<"$headers"; then
    echo "::error::Missing security header on /: ${h}"
    exit 1
  fi
done
echo "✓ / returns security headers"

echo "Smoke test passed."
