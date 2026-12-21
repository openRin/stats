## Linked Issue

<!-- Use Fixes #123 / Closes #123 / Resolves #123 so the release notifier bot tracks this fix automatically. -->
Fixes #

## Target Branch

- [ ] `main` (default — features and all bugfixes land here first)
- [ ] `release/*` (cherry-picked bugfix only; never merge features into `release/*`)

## Summary

<!-- Concise summary of what changed and why. -->

## Implicit Assumptions & Blind-Spot Check

- **Explicit assumptions**: <!-- What unstated constraints did this change rely on? -->
- **Non-goals / trade-offs**: <!-- What was intentionally left out or traded off? -->
- **Top pre-mortem failure mode**: <!-- If this breaks in production next week, what is the most likely cause and how is it mitigated? -->

## Verification Evidence

- [ ] `bun run build`
- [ ] `bun run check` (including `openrin check-i18n`)
- [ ] `bun run lint` (includes `check-styles` and `check-guards`)
- [ ] `bun run test`

<!-- Paste relevant test counts, command output, curl checks, or screenshots below. -->

## Docs Sync Checklist

- [ ] Updated `docs/zh_CN/` and `docs/en_US/` (kept `# H1` titles identical) — or confirmed no docs impact
- [ ] Kept changes localized to owning plugins/packages without breaking SDK boundaries
