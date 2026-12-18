# OpenRin Stats — Edge Status & Alert Desk

[English](./README.md) | [简体中文](./README_zh_CN.md)

Edge-native service availability monitoring, incident desk, public status page, dynamic SVG badges, and HMAC-signed webhook alerting built on the exact same [`@openrin/*` SDK](https://github.com/openRin/sdk) that powers [OpenRin](https://github.com/openRin/Rin)—with zero blog plugins and zero local `apps/` or `scripts/` directories.

## Architecture & Included Plugins (11)

`rin.config.ts` composes 7 shared platform plugins from `@openrin/plugin-*` with 4 domain plugins in `plugins/*`, while `@openrin/cli` (`openrin sync|build|dev|deploy`) synthesizes `.rin/generated/*` and `.rin/dist/*` to run `@openrin/web-host` and `@openrin/admin-app`:

- **Domain Plugins (`plugins/*`)**:
  - **`monitors`** ([docs](./docs/en_US/monitors.md)): D1-backed HTTP availability targets (`monitors/targets` AdminResource), Cron + Queue probe scheduling, `monitor:status-changed` events, `monitor.down` / `monitor.recovered` notifications, dashboard overview widget, and MCP tools (`list_monitors`, `probe_monitor`).
  - **`incidents`** ([docs](./docs/en_US/incidents.md)): Automated incident lifecycle from `monitor:status-changed` events and Cloudflare Email Routing inbound alerts (`incidents:inbound-alert`), `incidents/events` AdminResource with `acknowledge`/`resolve` actions, `incident.opened` / `incident.resolved` notifications, and MCP tools (`list_incidents`, `create_incident`, `resolve_incident`).
  - **`status-page`** ([docs](./docs/en_US/status-page.md)): Public SSR status dashboard (`/`), incident timeline (`/incidents`, `/incidents/:id`), `/_live/` pulse fragment (`status:pulse`), and dynamic SVG status badges (`/badge/:slug.svg`).
  - **`theme-status`** ([docs](./docs/en_US/theme-status.md)): `Edge Status` minimal operational theme with zero-FOUC 3-way color mode, compact layout, and theme settings.
- **Platform Plugins (`@openrin/plugin-*` SDK)**: `admin-console`, `auth`, `renderer-jsx`, `themes`, `notifications`, `modules`, `mcp`.
- **Locked Core Plugins**: `admin-console`, `auth`, `renderer-jsx`, `modules`, `monitors`, `status-page`.

## Developer Documentation

- [OpenRin Stats Overview](./docs/en_US/overview.md) ([中文](./docs/zh_CN/overview.md))
- [Service Monitors (`monitors`)](./docs/en_US/monitors.md) ([中文](./docs/zh_CN/monitors.md))
- [Incident Desk (`incidents`)](./docs/en_US/incidents.md) ([中文](./docs/zh_CN/incidents.md))
- [Status Page & Badges (`status-page`)](./docs/en_US/status-page.md) ([中文](./docs/zh_CN/status-page.md))
- [Status Theme (`theme-status`)](./docs/en_US/theme-status.md) ([中文](./docs/zh_CN/theme-status.md))

## Local Development

```bash
bun install
bun run db:migrate:local
bun run dev
```

Useful workspace commands:

```bash
bun run dev:admin      # Start standalone Admin SPA dev server
bun run plugins:sync   # Sync rin.config.ts into .rin/generated/*
bun run build          # Sync plugins, build Admin SPA & Worker bundle
bun run check          # TypeScript typecheck across all packages
bun run lint           # Biome lint & format check
bun run test           # Unit tests & full-stack status E2E test
bun run deploy         # Deploy to Cloudflare Workers
```

## Deploy to Cloudflare Workers

Set `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` in GitHub Actions Secrets (or run `bun run deploy` locally with Wrangler/token configured) to provision D1 (`rin-stats`), Queue (`rin-stats-tasks`, `max_batch_size: 1`), Cron (`*/5 * * * *`), and deploy the Worker. See [OpenRin Stats Overview](./docs/en_US/overview.md#cloudflare-workers-deployment) for all deployment variables.
