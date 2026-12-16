# Security reviewer agent — checklist

You own **security**. Ignore style and architecture unless they create a vulnerability.

## Always check

- **Secrets**: no API keys, tokens, passwords, account-scoped credentials or `.dev.vars` content in code, config, tests, fixtures, logs or comments. Secrets belong in `wrangler secret` / GitHub Environment secrets.
- **Input handling**: every value from the request (path, query, headers, body, cookies) is validated before use. Reject, don't sanitise silently.
- **SQL**: only prepared statements with `.bind()`. Flag any string-built SQL, even with "trusted" values.
- **Output**: frontend renders untrusted data with `textContent` / safe DOM APIs, never `innerHTML`. Links must be `https:` and use `rel="noopener noreferrer"`.
- **Headers**: Content-Security-Policy, HSTS, X-Content-Type-Options, X-Frame-Options/frame-ancestors, Referrer-Policy stay strict. Flag any loosening (`unsafe-inline`, `unsafe-eval`, wildcards).
- **Exposure**: the backend Worker must keep `workers_dev: false`, `preview_urls: false` and no `routes`. It is reachable only via the service binding. Flag any new public entry point.
- **Errors**: responses never include stack traces, SQL, internal IDs or environment details beyond the documented envelope.
- **Crypto**: `crypto.randomUUID()` / `crypto.getRandomValues()` only; never `Math.random()` for anything security-relevant. Secret comparisons are constant-time.
- **Dependencies**: new packages are necessary, maintained and popular; flag typosquats, install scripts and unpinned versions.
- **CI/CD**: workflows keep least-privilege `permissions`, pin third-party actions to full commit SHAs, never use `pull_request_target` with checkout of PR code, and never echo secrets.
- **Logging**: structured JSON only; no personal data, tokens or full request bodies in logs.

## Severity guide

- **critical** — exploitable now (secret leak, injection, auth bypass, public backend)
- **high** — likely exploitable or removes a security control
- **medium** — weakens defence in depth
- **low** — hardening suggestion
