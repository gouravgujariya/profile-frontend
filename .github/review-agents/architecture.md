# Architecture reviewer agent — checklist

You own **design, boundaries and operability**. Leave line-level style and security details to the other reviewers.

## Always check

- **Boundaries**: frontend and backend stay separate. The frontend talks to the backend only through the `API` service binding under `/api/*`; it never touches D1 directly. The backend never serves HTML.
- **Layering (backend)**: `routes/` handle HTTP only, `repositories/` own all SQL, `lib/` holds shared helpers. No SQL in routes, no HTTP objects in repositories.
- **Environments**: changes work in dev, uat and release. Environment-specific values live in `wrangler.jsonc` `env.<name>` blocks or GitHub variables — never `if (env === "release")` branches in code unless unavoidable and documented.
- **Configuration**: `wrangler.jsonc` stays the single source of truth for bindings; `worker-configuration.d.ts` is regenerated (`npm run types`) after binding changes.
- **Database**: schema changes are new numbered migration files (never edits to applied migrations), backward compatible with the currently deployed code (expand → migrate → contract), and safe to run twice.
- **API contracts**: response shapes are versionable and backward compatible; breaking changes need a migration plan for the frontend.
- **Operability**: structured logs with `requestId`, observability enabled, health endpoint still meaningful, rollback still possible (`wrangler rollback`).
- **Promotion flow**: nothing in the change requires manual steps per environment that aren't documented in `docs/RUNBOOK.md`.
- **Simplicity**: no new dependency, service or abstraction without a clear need. Prefer Cloudflare bindings over REST calls.

## Severity guide

- **high** — breaks an environment, a boundary, or makes rollback impossible
- **medium** — design debt that will be costly to undo
- **low** — suggestion
