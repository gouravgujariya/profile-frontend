# Runbook

Operational procedures. Commands assume you are in a clone of the repo and logged in with `npx wrangler login` (or have `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID` set).

## Deploy

Deploys are automatic when an environment branch changes (see [ENVIRONMENTS.md](ENVIRONMENTS.md)). To re-run one: **Actions → Deploy → Run workflow** and pick the branch (`dev`, `uat` or `release`).

Never run `wrangler deploy` by hand against uat or release. The top-level config deliberately cannot be deployed (placeholder IDs), so a forgotten `--env` fails safely.

## Roll back

Fastest — revert to the previous Worker version (code only, database untouched):

```bash
npx wrangler deployments list --env <dev|uat|release>
npx wrangler rollback --env <dev|uat|release>            # previous version
npx wrangler rollback <version-id> --env <env> -m "reason"
```

Then fix forward: revert the bad PR so the environment branch matches what is running.

## Database

| Task                                | Command                                                                                                                                |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Create a migration                  | `npm run db:migrations:new -- <short_name>` (backend)                                                                                  |
| Apply locally                       | `npm run db:migrate:local`                                                                                                             |
| See pending remote migrations       | `npx wrangler d1 migrations list DB --remote --env <env>`                                                                              |
| Query (read-only check)             | `npx wrangler d1 execute DB --remote --env <env> --command "SELECT count(*) FROM profile_link"`                                        |
| Point-in-time restore (Time Travel) | `npx wrangler d1 time-travel info profile-db-<env>` then `npx wrangler d1 time-travel restore profile-db-<env> --timestamp <ISO-8601>` |

Rules: migrations are append-only, applied automatically before each backend deploy, and must not break the code that is currently live.

## Hotfix to release

Preferred: fix in `dev` as usual (small PR), then promote `dev → uat → release` quickly.

If `dev` contains work that must not ship yet:

1. `git checkout -b hotfix/<name> origin/release`, fix, open a PR **into `release`** (the Promotion guard allows `hotfix/*`).
2. Merge, approve the deploy, verify.
3. Back-merge: open PRs `release → uat` and then `uat → dev` (merge commits) so the fix is not lost.

If production is down and you cannot wait: roll back first (above), then follow the flow.

## Rotate the Cloudflare API token

1. Cloudflare dashboard → Manage account → Account API tokens → create a new token with the same permissions (Workers Scripts Edit, D1 Edit) for the one environment.
2. GitHub → `profile-frontend` and `profile-backend` → Settings → Environments → `<env>` → update `CLOUDFLARE_API_TOKEN`.
3. Re-run the Deploy workflow to confirm, then delete the old token.

## Incident checklist

1. Check the site and `/api/health`.
2. Cloudflare dashboard → Workers → `profile-web-<env>` / `profile-api-<env>` → **Logs** (search by `requestId`) and **Traces**.
3. Roll back if a deploy caused it.
4. Write a short post-mortem in the repo's issues: what happened, impact, fix, prevention.
