# Architecture

The profile platform is two Cloudflare Workers per environment plus one D1 database, everything on Cloudflare.

```mermaid
flowchart LR
  U[Browser] -->|HTTPS| W["profile-web-&lt;env&gt;<br/>frontend Worker<br/>(public workers.dev URL)"]
  W -->|static files| A[(Workers Static Assets<br/>HTML / CSS / JS)]
  W -->|"/api/* via service binding API<br/>(private, no internet hop)"| B["profile-api-&lt;env&gt;<br/>backend Worker<br/>(NO public URL)"]
  B -->|binding DB| D[(D1<br/>profile-db-&lt;env&gt;)]
```

## Components

| Component | Repo               | Runtime                             | Responsibility                                                                                              |
| --------- | ------------------ | ----------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Frontend  | `profile-frontend` | Worker + Static Assets (Vite build) | Serves the website, security headers, rate-limits `/api/*` and forwards it to the backend                   |
| Backend   | `profile-backend`  | Worker (Hono)                       | JSON API, validation, all database access                                                                   |
| Database  | —                  | D1 (SQLite)                         | `profile`, `profile_link`, `campaign`, `campaign_usage`, `waitlist` tables; schema in backend `migrations/` |

## Request flow

1. The browser loads `https://profile-web-<env>.gouravgujariya.workers.dev/`. Static Assets serve the HTML/JS/CSS with the headers from `public/_headers` — the Worker code does not run for static files.
2. The page calls `/api/profile` on the **same origin** (no CORS needed).
3. `assets.run_worker_first: ["/api/*"]` sends that request to the frontend Worker, which:
   - allows only `GET`/`HEAD`, plus same-origin JSON `POST` on `/api/campaigns`, `/api/waitlist` and `/api/events` (page views, sent to PostHog and never to the backend),
   - rate-limits per client IP (Workers Rate Limiting binding),
   - strips cookies/authorization and forwards an allow-list of headers plus a fresh `X-Request-Id`,
   - calls the backend through the `API` **service binding**.
4. The backend validates the request, reads D1 with prepared statements and returns JSON with strict security headers.
5. The frontend Worker passes back an allow-list of response headers and adds its own security headers.

## Why the backend has no public URL

`workers_dev: false`, `preview_urls: false` and no `routes` mean the backend cannot be reached from the internet at all. Service bindings only work between Workers on the same Cloudflare account, so the only way in is through the frontend Worker of the same environment. This removes a whole class of attacks (direct API abuse, CORS mistakes, scraping) without needing API keys.

## Environments

Each environment has completely separate Workers, database, rate-limit namespace, GitHub Environment (secrets) and branch (`dev`, `uat`, `release`). See [ENVIRONMENTS.md](ENVIRONMENTS.md).

## Observability

- Workers Logs + Traces are enabled for every Worker (`observability` in `wrangler.jsonc`).
- All logs are structured JSON and carry the `requestId` that the frontend generates and the backend echoes, so one request can be followed across both Workers.
- `GET /api/health` reports liveness and database reachability; deploys run `scripts/smoke-test.sh` against it.

## Technology choices

| Choice                                            | Why                                                                        |
| ------------------------------------------------- | -------------------------------------------------------------------------- |
| Cloudflare Workers                                | Global edge runtime, no servers, free tier fits a profile site             |
| Static Assets (not Pages)                         | Cloudflare's current recommendation; one Worker serves files and API proxy |
| Service bindings                                  | Private, zero-latency Worker-to-Worker calls                               |
| D1                                                | Managed SQLite on Cloudflare with migrations and Time Travel backups       |
| Hono                                              | Small, typed router built for Workers                                      |
| Vite + vanilla TypeScript                         | Fast build, tiny bundle, no framework lock-in for a simple site            |
| Vitest (+ `@cloudflare/vitest-plugin` in backend) | Tests run inside the real Workers runtime with a real local D1             |
