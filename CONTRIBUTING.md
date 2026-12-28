# Contributing

## Ground rules

- **`dev` is the default branch** and the only place new work lands. `uat` and `release` only receive promotion PRs (see [docs/ENVIRONMENTS.md](docs/ENVIRONMENTS.md)).
- `dev`, `uat` and `release` are protected: no direct pushes, no force-pushes, no deletion. Every change is a pull request with green checks.
- Keep PRs small and focused (aim for under ~400 changed lines).

## Workflow

```bash
git checkout dev && git pull
git checkout -b feature/short-description   # or fix/…, chore/…, docs/…
# …make changes…
npm run check                                # format, lint, typecheck, tests, build
git commit -m "feat: add contact links"     # Conventional Commits
git push -u origin HEAD                      # then open a PR into dev
```

Merge feature PRs into `dev` with **Squash and merge**. Promotion PRs (`dev → uat`, `uat → release`) and back-merges (`release → uat`, `uat → dev`) use **Create a merge commit**.

### Commit messages — [Conventional Commits](https://www.conventionalcommits.org)

`feat:` new behaviour · `fix:` bug fix · `docs:` · `refactor:` · `test:` · `chore:` (tooling, deps) · `ci:` (workflows). Add `!` for breaking changes (`feat!: …`).

## What runs on your PR

| Check                 | What it does                                                                                                                                                  | Blocks merge                                      |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| **Promotion guard**   | Only allows feature → dev → uat → release (or hotfix/* → release), from branches of this repo                                                                 | Yes                                               |
| **CI**                | Prettier, ESLint (strict, type-aware), TypeScript, tests, wrangler build for all envs, `npm audit`                                                            | Yes                                               |
| **End-to-end**        | Starts the frontend and backend together (this branch + the other repo's target branch) and uses the site in a real Chrome. The internet and the AI are faked | Yes, once added to the branch rules               |
| **CodeQL**            | Security static analysis of code and workflows (the scan must complete; review any alerts it raises under Security → Code scanning)                           | Yes                                               |
| **Dependency Review** | Blocks vulnerable / disallowed-licence dependencies                                                                                                           | Yes                                               |
| **AI Review**         | Security, code-quality and architecture reviewer agents comment on the diff (PRs into `dev` and hotfixes)                                                     | No (advisory) — address or reply to every comment |

## Definition of done

- Tests cover the change; `npm run check` passes.
- Docs updated if behaviour, configuration or scripts changed.
- No secrets in code. Local secrets go in `.dev.vars` (git-ignored); deployed Worker secrets follow _Add or change a Worker secret_ in [docs/RUNBOOK.md](docs/RUNBOOK.md).
- Database changes are a **new** migration file and backward compatible.
- After merge, check the change on the dev site.

## Code style

Enforced by Prettier + ESLint; don't fight the tools. Project conventions for humans and AI agents are in [CLAUDE.md](CLAUDE.md).
