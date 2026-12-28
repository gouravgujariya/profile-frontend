# CLAUDE.md — profile-frontend conventions

Read by Claude Code and the AI reviewer agents. Humans: this is the short version of how we write code here.

## What this is

Vite-built static site served by Workers Static Assets, plus a small Worker that proxies `/api/*` to the private backend over the `API` service binding. Branches are environments: `dev` (default) → `uat` → `release`; a push to a branch deploys that environment. New work targets `dev` only.

## Commands

- `npm run check` — must pass before every PR
- `npm test` — Worker tests in Node with fake bindings; browser tests in happy-dom
- `npm run test:e2e` — starts this repo and `../profile-backend` together and drives them in Chrome; run it after any change to `/api`, a page or the proxy
- `npm run types` — regenerate `worker-configuration.d.ts` after any `wrangler.jsonc` change

## Rules

1. **Boundary**: the frontend never talks to D1 or any backend URL directly — only same-origin `/api/*`, which the Worker forwards through the service binding.
2. **XSS**: render API data with `textContent` / element properties. `innerHTML`, `outerHTML`, `insertAdjacentHTML` are lint errors. Links must be `https:` with `rel="noopener noreferrer"`.
3. **Validation**: every API response goes through a parser in `src/api.ts` before use.
4. **CSP**: only same-origin scripts and styles. No inline scripts/styles, no third-party CDNs. Header changes go in both `public/_headers` and `worker/security-headers.ts`.
5. **Proxy**: forward only allow-listed request headers (never cookies/authorization); return only allow-listed response headers.
6. **Types**: use the generated `Env`; no `any`. Browser code is type-checked with `tsconfig.app.json`, Worker code with `tsconfig.json`.
7. **Promises**: always `await` or `ctx.waitUntil()`; no floating promises in the Worker.
8. **Logging**: structured JSON via `log()` with `requestId`; no personal data.
9. **Tests**: every behaviour change has a test. If an old test fails, the change broke something that worked: fix the code, or say in the PR why the old behaviour should go.
10. **Dependencies**: keep the browser bundle tiny; justify any new runtime dependency.
