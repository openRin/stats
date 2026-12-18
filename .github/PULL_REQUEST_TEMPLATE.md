## Linked Issue

<!-- Use Fixes #123 / Closes #123 / Resolves #123 so the release notifier bot tracks this fix automatically. -->
Fixes #

## Target Branch

- [ ] `main` (default — features and all bugfixes land here first)
- [ ] `release/*` (cherry-picked bugfix only; never merge features into `release/*`)

## Summary

<!-- Concise summary of what changed and why. -->

## Verification Evidence

- [ ] `bun run build`
- [ ] `bun run check` (including `openrin check-i18n`)
- [ ] `bun run lint`
- [ ] `bun run test`

<!-- Paste relevant test counts, command output, curl checks, or screenshots below. -->

## Docs Sync Checklist

- [ ] Updated `docs/zh_CN/` and `docs/en_US/` (kept `# H1` titles identical) — or confirmed no docs impact
- [ ] Kept changes localized to owning plugins/packages without breaking SDK boundaries
