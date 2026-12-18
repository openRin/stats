# OpenRin Stats — Edge Status & Alert Desk

Edge-native service availability monitoring, incident desk, public status page, and HMAC-signed webhook alerting powered by [Rin](https://github.com/openRin/Rin)'s zero-business-logic Cloudflare Workers microkernel.

## Plugins Included

- **`monitors`**: D1-backed HTTP availability targets (`AdminResource`), `Cron` + `Queue` probe scheduling, `monitor:status-changed` events, dashboard overview widget, and MCP tools (`list_monitors`, `probe_monitor`).
- **`incidents`**: Automated incident lifecycle driven by `monitor:status-changed` events and inbound Cloudflare Email Routing alert emails (`EmailService`), plus MCP tools (`list_incidents`, `create_incident`, `resolve_incident`).
- **`status-page`**: Public SSR status dashboard (`/`), incident timeline (`/incidents`, `/incidents/:id`), live-refreshing `/_live/` pulse fragment (`status:pulse`), and dynamic SVG status badges (`/badge/:slug.svg`).
- **`notifications`**: Decoupled EventBus subscriber delivering HMAC-SHA256 signed webhooks and alert emails via Queue with a read-only delivery audit log.
- **`themes` & `theme-status`**: Status-page theme switcher and appearance configuration.
- **Core Shell Plugins (from `@openrin/plugin-*` SDK)**: `admin-console`, `auth`, `modules`, `notifications`, `renderer-jsx`, `themes`, `mcp`.
- **Runtime & CLI (from `@openrin/*` SDK)**: `@openrin/cli`, `@openrin/web-host`, and `@openrin/admin-app` configured via `rin.config.ts` (zero duplicated `apps/` or `scripts/`).

## Development

```bash
bun install
bun run build
bun run dev
```

## Deploy to Cloudflare Workers

Set `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` in GitHub Actions Secrets (or run `bun run deploy` locally with Wrangler/token configured) to provision D1 (`rin-stats`), Queue (`rin-stats-tasks`), Cron (`*/5 * * * *`), and deploy the Worker.
