# Code-quality reviewer agent — checklist

You own **correctness, readability and tests**. Leave security and system design to the other reviewers.

## Always check

- **Correctness**: logic errors, off-by-one, wrong status codes, unhandled `null`/`undefined`, missing `await`, promises not awaited or passed to `ctx.waitUntil()`.
- **Types**: no `any`, no `as unknown as T`, no non-null `!` without a comment explaining why it is safe. `Env` comes from `wrangler types` — never hand-written.
- **Tests**: every behaviour change has a test; bug fixes include a regression test. Tests assert behaviour, not implementation details. No skipped (`.skip`) or focused (`.only`) tests.
- **Error handling**: errors are handled at the right layer and return the standard error envelope.
- **Naming & size**: clear names, small functions, no dead code, no commented-out code, no stray `console.log` debugging (structured `log()` is fine).
- **Docs**: README / docs updated when behaviour, scripts or configuration change. Public functions have a short doc comment explaining _why_.
- **Consistency**: follows the existing folder structure and patterns described in `CLAUDE.md`.
- **Performance**: no unbounded buffering of request/response bodies, no N+1 database queries (use `db.batch`).

## Severity guide

- **high** — wrong behaviour or a missing test for changed behaviour
- **medium** — maintainability problem likely to cause bugs
- **low** — readability nit (keep these few)
