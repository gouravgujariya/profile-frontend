# Security

## Reporting a vulnerability

Please **do not open a public issue**. Use GitHub's private reporting: **Security → Report a vulnerability** on this repository. You will get a reply within 3 working days.

## Security model (summary)

| Layer        | Control                                                                                                                                                                                       |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Network      | Backend Worker has no public URL; reachable only via the frontend's service binding                                                                                                           |
| Edge         | Per-IP rate limiting on `/api/*`; only `GET`/`HEAD` accepted                                                                                                                                  |
| Browser      | Strict CSP (`'self'` only, no inline script), HSTS, `X-Frame-Options: DENY`, `nosniff`, Referrer-Policy, Permissions-Policy, COOP/CORP                                                        |
| Application  | Runtime validation of all API data, DOM rendering without `innerHTML` (lint-enforced), prepared SQL statements only, generic error messages                                                   |
| Data         | D1 constraints (e.g. `https://` links only), append-only migrations, Time Travel point-in-time recovery                                                                                       |
| Secrets      | Never in git. Cloudflare API tokens are per-environment GitHub **Environment** secrets (`deploy-<env>`), exposed only to the wrangler steps; static assets are built in a job with no secrets |
| Supply chain | Lockfile installs with `--ignore-scripts`, `npm audit`, Dependency Review, Dependabot, all GitHub Actions pinned to commit SHAs                                                               |
| AI review    | Reviewer agents have no shell; they can only read the checkout and comment. Advisory only                                                                                                     |
| Code review  | Protected `dev` / `uat` / `release` branches, promotion guard, required checks, CodeQL, three AI reviewer agents, code owners                                                                 |
| Release      | Each GitHub Environment only deploys from its own branch; production deploy requires manual approval                                                                                          |
| GitHub       | Secret scanning + push protection enabled                                                                                                                                                     |

## Handling secrets

- Local development: `.dev.vars` (git-ignored).
- Deployed Workers: `npx wrangler secret put NAME --env <env>`.
- CI: GitHub Environment secrets. Never print secrets in logs.
- If a secret leaks: revoke it immediately, rotate (see [docs/RUNBOOK.md](docs/RUNBOOK.md)), then clean history.
