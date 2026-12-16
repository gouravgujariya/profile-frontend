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
3. **Promote to release**: open a PR **`uat` → `release`** — [frontend](https://github.com/gouravgujariya/profile-frontend/compare/release...uat?expand=1) · [backend](https://github.com/gouravgujariya/profile-backend/compare/release...uat?expand=1). Merge with a merge commit, then **approve the deployment** in the Actions run (the `release` environment requires it).

The **Promotion guard** check blocks any other path (e.g. a feature branch straight into `release`).

### Order of promotion

When a change touches both sides, promote the **backend first**, then the frontend. Database migrations must be backward compatible with the frontend currently running (expand → migrate → contract).

## GitHub configuration (per repo)

| Kind                 | Name                    | Where                                                  | Value                                                                           |
| -------------------- | ----------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------- |
| Environments         | `dev`, `uat`, `release` | Settings → Environments                                | Each allows deployments only from its own branch; `release` requires a reviewer |
| Variable             | `CLOUDFLARE_ACCOUNT_ID` | Settings → Secrets and variables → Actions → Variables | Cloudflare account id                                                           |
| Environment variable | `SITE_URL`              | Settings → Environments → `<env>`                      | frontend URL of that environment                                                |
| Environment secret   | `CLOUDFLARE_API_TOKEN`  | Settings → Environments → `<env>`                      | Cloudflare API token for that environment only (Workers Scripts Edit + D1 Edit) |
| Secret               | `ANTHROPIC_API_KEY`     | Settings → Secrets and variables → Actions             | enables the AI reviewer agents (optional)                                       |
| Rulesets             | `dev`, `uat + release`  | Settings → Rules → Rulesets                            | PR required, required checks, no force-push/deletion, merge-method rules        |

Each environment has **its own** Cloudflare API token, so one can be revoked without touching the others.
