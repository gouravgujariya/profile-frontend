#!/usr/bin/env bash
# Post-deploy smoke test. Usage: scripts/smoke-test.sh https://profile-web-dev.<subdomain>.workers.dev
# Checks that:
#   1. the API (frontend Worker -> service binding -> backend -> D1) is healthy,
#   2. the profile endpoint returns data (schema + seed are in place),
#   3. the backend has NO public URL,
#   4. the home page is served with the expected security headers,
#   5. the campaign feature is reachable. Nothing is created and the AI is never
#      called, so this is free and safe on every environment,
#   6. the About and Pricing pages are served and sign-ups reach the backend.
#      The test address is invalid on purpose, so nobody is added to the list.
set -euo pipefail

SITE_URL="${1:?usage: smoke-test.sh <site-url>}"
SITE_URL="${SITE_URL%/}"
ATTEMPTS=6
IS_BACKEND=false
[[ "${GITHUB_REPOSITORY:-}" == *-backend ]] && IS_BACKEND=true

# Prints "<http_code> <body>" for a URL.
fetch() { curl -sS --max-time 10 -w ' %{http_code}' "$1" 2>/dev/null || echo " 000"; }

echo "Smoke testing ${SITE_URL}"

# 1. Health endpoint (retry: new deployments take a few seconds to propagate).
bootstrap=false
for i in $(seq 1 "$ATTEMPTS"); do
  out="$(fetch "${SITE_URL}/api/health")"
  code="${out##* }"
  body="${out% *}"
  if [ "$code" = "200" ] && grep -q '"status":"ok"' <<<"$body"; then
    echo "✓ /api/health: $body"
    break
  fi
  if [ "$i" -eq "$ATTEMPTS" ]; then
    # Bootstrap case only: the very first backend deploy happens before its
    # frontend Worker exists, so workers.dev answers with its own non-JSON 404.
    # A JSON error from our own Workers is always a real failure.
    root_code="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 10 "${SITE_URL}/" 2>/dev/null || echo 000)"
    if [ "$IS_BACKEND" = true ] && [ "$code" = "404" ] && [ "$root_code" = "404" ] && ! grep -q '"error"' <<<"$body"; then
      echo "::warning::Frontend at ${SITE_URL} is not deployed yet — skipping end-to-end checks for this first backend deploy."
      bootstrap=true
      break
    fi
    echo "::error::/api/health did not report ok after ${ATTEMPTS} attempts (HTTP ${code}): ${body}"
    exit 1
  fi
  sleep 5
done

# 2. Profile endpoint (proves migrations ran and data is readable).
if [ "$bootstrap" = false ]; then
  out="$(fetch "${SITE_URL}/api/profile")"
  code="${out##* }"
  if [ "$code" != "200" ] || ! grep -q '"fullName"' <<<"${out% *}"; then
    echo "::error::/api/profile returned HTTP ${code}"
    exit 1
  fi
  echo "✓ /api/profile returns the profile"
fi

# 3. The backend must never be publicly reachable.
API_URL="${SITE_URL/profile-web-/profile-api-}"
if [ "$API_URL" != "$SITE_URL" ]; then
  api_code="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 10 "${API_URL}/api/health" 2>/dev/null || echo 000)"
  if [ "$api_code" = "200" ]; then
    echo "::error::Backend is publicly reachable at ${API_URL} — it must only be reachable via the service binding."
    exit 1
  fi
  echo "✓ backend is not publicly reachable (${API_URL} → HTTP ${api_code})"
fi

# 4. Home page + security headers (frontend). Retried: on a brand-new Worker
#    the static assets can take a few seconds longer to propagate than the code.
if [ "$bootstrap" = false ]; then
  for i in $(seq 1 "$ATTEMPTS"); do
    headers="$(curl -sS -D - -o /dev/null --max-time 10 "${SITE_URL}/" 2>/dev/null || true)"
    status_line="$(head -n 1 <<<"$headers")"
    if grep -q ' 200' <<<"$status_line"; then
      break
    fi
    if [ "$i" -eq "$ATTEMPTS" ]; then
      echo "::error::Home page did not return 200 after ${ATTEMPTS} attempts: ${status_line}"
      exit 1
    fi
    sleep 5
  done
  for h in "content-security-policy" "strict-transport-security" "x-content-type-options" "x-frame-options" "referrer-policy"; do
    if ! grep -qi "^${h}:" <<<"$headers"; then
      echo "::error::Missing security header on /: ${h}"
      exit 1
    fi
  done
  echo "✓ / returns 200 with security headers"
fi

# 5. Campaigns. An unknown id proves the route and its database table exist.
if [ "$bootstrap" = false ]; then
  out="$(fetch "${SITE_URL}/api/campaigns/00000000-0000-4000-8000-000000000000")"
  if [ "${out##* }" != "404" ] || ! grep -q 'Campaign not found' <<<"${out% *}"; then
    echo "::error::/api/campaigns is not working: ${out}"
    exit 1
  fi
  echo "✓ /api/campaigns can read its table"
fi

# The backend is promoted first, so only the frontend may expect its own page.
if [ "$IS_BACKEND" = false ]; then
  out="$(fetch "${SITE_URL}/campaign")"
  if [ "${out##* }" != "200" ] || ! grep -q 'company-form' <<<"$out"; then
    echo "::error::/campaign did not return the campaign page (HTTP ${out##* })"
    exit 1
  fi
  code="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 10 -X POST -H 'Origin: https://not-our-site.example' "${SITE_URL}/api/campaigns" 2>/dev/null || echo 000)"
  if [ "$code" != "403" ]; then
    echo "::error::Another website could create campaigns: expected HTTP 403, got ${code}"
    exit 1
  fi
  echo "✓ /campaign is served and only our own page can create campaigns"

  # 6. About and Pricing.
  for page in "about:how-it-works" "pricing:waitlist-form"; do
    out="$(fetch "${SITE_URL}/${page%%:*}")"
    if [ "${out##* }" != "200" ] || ! grep -q "${page##*:}" <<<"$out"; then
      echo "::error::/${page%%:*} did not return its page (HTTP ${out##* })"
      exit 1
    fi
  done
  out="$(curl -sS -w ' %{http_code}' --max-time 10 -X POST -H "Origin: ${SITE_URL}" -H 'Content-Type: application/json' -d '{"email":"not-an-address","plan":"free"}' "${SITE_URL}/api/waitlist" 2>/dev/null || echo ' 000')"
  if [ "${out##* }" != "400" ] || ! grep -q 'invalid_email' <<<"$out"; then
    echo "::error::Signing up does not work (was the backend deployed first?): ${out}"
    exit 1
  fi
  echo "✓ /about and /pricing are served and sign-ups reach the backend"
fi

echo "Smoke test passed."
