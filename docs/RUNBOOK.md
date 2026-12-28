# Runbook

Operational procedures. Commands assume you are in a clone of the repo and logged in with `npx wrangler login` (or have `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID` set).

## Deploy

Deploys are automatic when an environment branch changes (see [ENVIRONMENTS.md](ENVIRONMENTS.md)). To re-run one: **Actions → Deploy → Run workflow** and pick the branch (`dev`, `uat` or `release`).

Never run `wrangler deploy` by hand against uat or release, and always pass `--env`. The top-level config is the _local_ environment: in the backend its placeholder D1 id makes a deploy fail; in the frontend it has no public URL (`workers_dev: false`).

## Roll back

**Automatic:** if the post-deploy smoke test fails, the Deploy workflow rolls the Worker back to the previous version by itself (code only — the database is untouched).

**Manual** — revert to the previous Worker version (code only, database untouched):

```bash
npx wrangler deployments list --env <dev|uat|release>
npx wrangler rollback --env <dev|uat|release>            # previous version
npx wrangler rollback <version-id> --env <env> -m "reason"
```

Then fix forward so the branches match what is running. **Do not use GitHub's Revert button on `uat`/`release`** (its `revert-*` branch is rejected by the Promotion guard, and reverting a promotion merge makes the next promotion skip those changes). Instead:

- Normal case: revert the bad PR **in `dev`** (`git revert <sha>` on a `fix/…` branch → PR into dev), then promote as usual.
- Urgent case: `git checkout -b hotfix/revert-<name> origin/release`, `git revert -m 1 <merge-sha>`, PR into `release`, then back-merge (see Hotfix). Later, "revert the revert" in dev when the change is fixed.

## Database

| Task                                | Command                                                                                                                                |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Create a migration                  | `npm run db:migrations:new -- <short_name>` (backend)                                                                                  |
| Apply locally                       | `npm run db:migrate:local`                                                                                                             |
| See pending remote migrations       | `npx wrangler d1 migrations list DB --remote --env <env>`                                                                              |
| Query (read-only check)             | `npx wrangler d1 execute DB --remote --env <env> --command "SELECT count(*) FROM profile_link"`                                        |
| Point-in-time restore (Time Travel) | `npx wrangler d1 time-travel info profile-db-<env>` then `npx wrangler d1 time-travel restore profile-db-<env> --timestamp <ISO-8601>` |

Rules: migrations are append-only, applied automatically before each backend deploy, and must not break the code that is currently live. Every backend deploy logs a D1 Time Travel restore point (step _Record D1 restore point_) just before migrations run — use that timestamp/bookmark if you need to restore.

## Hotfix to release

Preferred: fix in `dev` as usual (small PR), then promote `dev → uat → release` quickly.

If `dev` contains work that must not ship yet:

1. `git checkout -b hotfix/<name> origin/release`, fix, open a PR **into `release`** (the Promotion guard allows `hotfix/*`).
2. Merge, approve the deploy, verify.
3. Back-merge: open PRs `release → uat` and then `uat → dev`, both with **Create a merge commit** (never squash a back-merge, or the fix reappears as a phantom diff in the next promotion).

If production is down and you cannot wait: roll back first (above), then follow the flow.

## Rotate the Cloudflare API token

1. Cloudflare dashboard → Manage account → Account API tokens → create a new token for that one environment (see _Least-privilege tokens_ in [ENVIRONMENTS.md](ENVIRONMENTS.md)).
2. GitHub → `profile-frontend` and `profile-backend` → Settings → Environments → `deploy-<env>` → **Environment secrets** → update `DEPLOY_<ENV>` (e.g. `DEPLOY_UAT`).
3. Re-run the Deploy workflow to confirm, then delete the old token.

## Incident checklist

1. Check the site and `/api/health`.
2. Cloudflare dashboard → Workers → `profile-web-<env>` / `profile-api-<env>` → **Logs** (search by `requestId`) and **Traces**.
3. Roll back if a deploy caused it.
4. Write a short post-mortem in the repo's issues: what happened, impact, fix, prevention.

## First-time setup of a new environment

1. Cloudflare: create the D1 database (`npx wrangler d1 create profile-db-<env>`) and put its id in the backend `wrangler.jsonc` under `env.<env>`.
2. Cloudflare: create the environment's API token(s) (see _Least-privilege tokens_ in [ENVIRONMENTS.md](ENVIRONMENTS.md)).
3. GitHub, both repos: create Environment `deploy-<env>` → deployment branches = `<env>` only → secret `DEPLOY_<ENV>` → variable `SITE_URL`. For production also add a required reviewer and turn off admin bypass.
4. GitHub, both repos: add `<env>` to the branch rulesets.
5. Deploy the **backend first** (its Worker must exist before the frontend's service binding can point at it), then the frontend.

## Add or change a Worker secret (runtime secret, e.g. an API key the Worker calls)

`npx wrangler secret put NAME --env <env>` — this creates a new Worker version immediately, so do it for `dev` first, test, then `uat`, then `release`. Never put secrets in `vars`. Locally, put them in `.dev.vars` (git-ignored).

## Monitoring with PostHog

### What visitors do (events)

The Worker sends these events; the browser loads nothing from PostHog and gets no cookie.

| Event              | When                           | Useful properties                                                                 |
| ------------------ | ------------------------------ | --------------------------------------------------------------------------------- |
| `$pageview`        | A page is opened               | `$pathname`, `$referring_domain`, `$geoip_country_code`                           |
| `website_read`     | Someone reads a website        | `outcome` (`ok` or the error code), `website` (host name), `pages`, `duration_ms` |
| `campaign_written` | Someone asks for a campaign    | `outcome`, `duration_ms`                                                          |
| `waitlist_joined`  | Someone signs up on `/pricing` | `outcome`, `plan` (never the email address)                                       |

Every event has `environment` (dev / uat / release): filter on it. No IP address, user agent, email address, company name or saved text is sent. A visitor's id changes every day, so "unique users" is correct per day but adds up over longer periods. Visitors with Do Not Track or Global Privacy Control are not counted.

- **Switch it on:** copy the project API key (`phc_…`) from PostHog → Project settings, then `npx wrangler secret put POSTHOG_KEY --env <env>`. **Off:** `npx wrangler secret delete POSTHOG_KEY --env <env>`.
- **Region:** `POSTHOG_HOST` in `wrangler.jsonc` is the EU, where the project is. A US project needs `https://us.i.posthog.com`.
- **No events arrive:** search the Worker logs for `analytics_rejected` (wrong key or region) or `analytics_failed`.

### What the servers log (logs)

Cloudflare can send the logs of both Workers to PostHog Logs without code. In this order, because a deploy may fail when the destination does not exist yet:

1. Cloudflare dashboard → Observability → Destinations → Add destination: name `posthog-logs`, type Logs, endpoint `https://eu.i.posthog.com/i/v1/logs`, header `Authorization` = `Bearer <project API key>`. See [Cloudflare's guide](https://developers.cloudflare.com/observability/export/opentelemetry/posthog/).
2. In `wrangler.jsonc` of each repo, add `"destinations": ["posthog-logs"]` to `observability.logs`, and deploy.

## Pricing and sign-ups

`/pricing` takes no money: choosing a plan only saves an email address. The list, how to read it and how to remove someone are in the backend's [runbook](https://github.com/gouravgujariya/profile-backend/blob/dev/docs/RUNBOOK.md#waitlist). When a plan opens, change `pricing.html` and the "What works today" part of `about.html`.

## Dependabot PRs that bump `wrangler`

A new wrangler ships a new runtime, so the `typecheck` step (`wrangler types --check`) fails until the generated types are refreshed:

```bash
git fetch origin && git checkout <dependabot-branch>
npm ci && npm run types && git commit -am "chore: regenerate worker types" && git push
```

## Rotate the Anthropic API key (AI reviewers)

Create a new key in the Claude Console → update the `ANTHROPIC_API_KEY` repository secret in both repos → delete the old key in the Console.

## Pause deployments

Settings → Environments → `deploy-<env>` → add a required reviewer (or for release, simply don't approve). To stop everything: Actions → Deploy → ⋯ → Disable workflow.
