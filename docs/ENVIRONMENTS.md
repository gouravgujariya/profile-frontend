# Environments and promotion

Two repos — `profile-frontend` and `profile-backend` — each with three long-lived branches. **Each branch is an environment.**

|                          | **dev**                                            | **uat**                                            | **release** (production)                               |
| ------------------------ | -------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------ |
| Branch (both repos)      | `dev` (default branch)                             | `uat`                                              | `release`                                              |
| Purpose                  | Integrate and try new work                         | Test and sign off before go-live                   | What real visitors see                                 |
| Website                  | https://profile-web-dev.gouravgujariya.workers.dev | https://profile-web-uat.gouravgujariya.workers.dev | https://profile-web-release.gouravgujariya.workers.dev |
| Frontend Worker          | `profile-web-dev`                                  | `profile-web-uat`                                  | `profile-web-release`                                  |
| Backend Worker (private) | `profile-api-dev`                                  | `profile-api-uat`                                  | `profile-api-release`                                  |
| D1 database              | `profile-db-dev`                                   | `profile-db-uat`                                   | `profile-db-release`                                   |
| Accepts PRs from         | `feature/*`, `fix/*`, …                            | `dev` (or back-merges)                             | `uat` or `hotfix/*`                                    |
| Merge method             | Squash                                             | Merge commit                                       | Merge commit                                           |
| GitHub Environment       | `deploy-dev`                                       | `deploy-uat`                                       | `deploy-release` (approval required)                   |
| Deploys when             | PR merged                                          | PR merged                                          | PR merged **and** deployment approved                  |
| Search engines           | `noindex`                                          | `noindex`                                          | indexed                                                |

## How code moves

```mermaid
flowchart LR
  F[feature/* branch] -->|PR · CI · 3 AI reviewers| D[dev]
  D -->|auto deploy| DE((dev env))
  D -->|PR dev → uat| U[uat]
  U -->|auto deploy| UE((uat env))
  U -->|PR uat → release| R[release]
  R -->|approve → deploy| RE((release env))
```

1. **Develop**: branch from `dev` (`feature/…`, `fix/…`), open a PR into `dev`, get CI + reviews green, **squash-merge**. Dev deploys automatically.
2. **Promote to UAT**: open a PR **`dev` → `uat`** — [frontend](https://github.com/gouravgujariya/profile-frontend/compare/uat...dev?expand=1) · [backend](https://github.com/gouravgujariya/profile-backend/compare/uat...dev?expand=1). CI runs, then **merge with a merge commit** (not squash — that keeps the branches in sync). UAT deploys automatically.
3. **Promote to release**: open a PR **`uat` → `release`** — [frontend](https://github.com/gouravgujariya/profile-frontend/compare/release...uat?expand=1) · [backend](https://github.com/gouravgujariya/profile-backend/compare/release...uat?expand=1). Merge with a merge commit, then **approve the deployment** in the Actions run (the `deploy-release` environment requires it).

The **Promotion guard** check blocks any other path (e.g. a feature branch straight into `release`).

### Order of promotion

When a change touches both sides, promote the **backend first**, then the frontend. Database migrations must be backward compatible with the frontend currently running (expand → migrate → contract).

## GitHub configuration (per repo)

| Kind                 | Name                                           | Where                                                                    | Value                                                                                                    |
| -------------------- | ---------------------------------------------- | ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| Environments         | `deploy-dev`, `deploy-uat`, `deploy-release`   | Settings → Environments                                                  | Each allows deployments only from its own branch; `deploy-release` requires a reviewer (no admin bypass) |
| Variable             | `CLOUDFLARE_ACCOUNT_ID`                        | Settings → Secrets and variables → Actions → Variables                   | Cloudflare account id                                                                                    |
| Environment variable | `SITE_URL`                                     | Settings → Environments → `deploy-<env>`                                 | frontend URL of that environment                                                                         |
| Environment secret   | `DEPLOY_DEV` / `DEPLOY_UAT` / `DEPLOY_RELEASE` | Settings → Environments → `deploy-<env>` → **Secrets** (never Variables) | Cloudflare API token for that environment only                                                           |
| Secret               | `ANTHROPIC_API_KEY`                            | Settings → Secrets and variables → Actions                               | enables the AI reviewer agents (optional)                                                                |
| Rulesets             | `dev`, `uat + release`                         | Settings → Rules → Rulesets                                              | PR required, required checks, no force-push/deletion, merge-method rules                                 |

Each environment has **its own** Cloudflare API token, so one can be revoked without touching the others.

> ⚠️ Keys always go in **Environment secrets**, never in Variables: variable values are printed in build logs, and this repo's logs are public.

### Least-privilege tokens (recommended)

Create each token as an **Account API token** with _Workers → Specified Workers → Editor_ on only that environment's Worker (`profile-web-<env>` for the frontend repo, `profile-api-<env>` for the backend repo) and, for the backend only, _D1 → Edit_. Then a dev key cannot touch release Workers. D1 permissions cannot yet be scoped per database; for full isolation put `release` in its own Cloudflare account.
