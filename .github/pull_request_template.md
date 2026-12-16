## What & why

<!-- One or two sentences: what changes and why. Link the issue. -->

## Type

- [ ] Feature
- [ ] Bug fix
- [ ] Refactor / chore
- [ ] Promotion (dev → uat or uat → release) — merge with a merge commit
- [ ] Hotfix (hotfix/* → release) — back-merge afterwards

## Checklist

- [ ] `npm run check` passes locally
- [ ] Tests added or updated for changed behaviour
- [ ] Docs updated (README / docs/) if behaviour, config or scripts changed
- [ ] No secrets, tokens or personal data in code, config or logs
- [ ] Database change? New migration file only, backward compatible with the running code
- [ ] Binding change? Ran `npm run types` and committed `worker-configuration.d.ts`

## How to test

<!-- Steps a reviewer can follow, plus the URL of the environment to check after deploy. -->
