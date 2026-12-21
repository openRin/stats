# OpenRin Stats Overview

`openRin/stats` (Edge Status & Alert Desk) is an open-source edge uptime monitoring, incident management, public status page, and alerting platform built on Cloudflare Workers, D1, and Queues. It ships **30-bar uptime sparklines, automated incident timelines, HMAC-SHA256 webhook and email alerts, and dynamic SVG status badges for your README**.

> [!NOTE]
> `openRin/stats` runs on the exact same [`@openrin/*` SDK](https://github.com/openRin/sdk) as the `openRin/Rin` blogging platform—with zero blog plugins (`entries`, `tags`, `comments`, etc.) bundled—showcasing OpenRin's microkernel in a dedicated operational monitoring app.

## Cloudflare Workers Deployment

`openRin/stats` is designed for Cloudflare's Free Tier and **only requires Workers + D1 + Queue** (no KV, R2, or Images required).

### Resource Bindings (`wrangler.jsonc`)

```jsonc
{
  "name": "rin-stats",
  "main": "./.rin/dist/web/server/index.js",
  "no_bundle": true,
  "rules": [{ "type": "ESModule", "globs": ["**/*.js"] }],
  "assets": {
    "directory": "./.rin/dist/web/client",
    "binding": "ASSETS"
  },
  "compatibility_date": "2026-09-23",
  "compatibility_flags": ["nodejs_compat"],
  "d1_databases": [
    {
      "binding": "DB",
      "database_name": "rin-stats",
      "migrations_dir": "./node_modules/@openrin/db/migrations"
    }
  ],
  "queues": {
    "producers": [{ "binding": "TASK_QUEUE", "queue": "rin-stats-tasks" }],
    "consumers": [{ "queue": "rin-stats-tasks", "max_batch_size": 1 }]
  },
  "triggers": {
    "crons": ["*/5 * * * *"]
  }
}
```

### CLI & GitHub Actions Deployment

- **Local CLI deploy**: Authenticate with Wrangler or export `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, then run `bun run deploy`. `@openrin/cli` automatically provisions or reuses D1 (defaulting to `"apac"`, override via `D1_LOCATION`) and Queue, applies core + plugin migrations, and deploys the Worker.
- **GitHub Actions deploy** (`.github/workflows/deploy.yml`): Add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` to repository Secrets to deploy automatically on push to `main` or via `workflow_dispatch`, followed by smoke checks against `/api/v1/health`, `/api/v1/setup/status`, `/api/v1/monitors`, `/api/v1/incidents`, and `/admin/`.

Optional repository Variables:

| Variable | Default | Description |
| :--- | :--- | :--- |
| `WORKER_NAME` | `rin-stats` | Cloudflare Worker script name |
| `DB_NAME` | `rin-stats` | D1 database name |
| `QUEUE_NAME` | `rin-stats-tasks` | Cloudflare Queue name |
| `D1_LOCATION` | `apac` (CLI default) | Location hint when creating a new D1 database |
| `WORKER_CRONS` | `*/5 * * * *` | Cron trigger schedule for monitor probing |
| `WORKER_CUSTOM_DOMAINS` | *(empty)* | Comma-separated custom domains attached to the Worker (e.g. `status.example.com`) |
| `RIN_PLUGINS` | *(empty)* | Extra community plugins or themes bundled at build time |

> [!TIP]
> After deploying, visit `/admin/` to finish first-run setup, add your first monitors, configure notification channels, and customize the status page appearance.

## Bundled Plugins

The app composes 7 shared platform plugins with 4 domain and theme plugins:

| Plugin ID | Source | Kind | Locked | Core Responsibility |
| :--- | :--- | :--- | :--- | :--- |
| `admin-console` | `@openrin/plugin-admin-console` | Platform plugin | Yes | Admin shell, dashboard, general settings, and system notices |
| `auth` | `@openrin/plugin-auth` | Platform plugin | Yes | Authentication, JWT/API tokens, RBAC permissions, and first-run setup |
| `renderer-jsx` | `@openrin/plugin-renderer-jsx` | Platform plugin | Yes | Sync Micro-JSX SSR renderer and page pipeline |
| `modules` | `@openrin/plugin-modules` | Platform plugin | Yes | Runtime module enable/disable management (`/api/v1/admin/modules`) |
| `themes` | `@openrin/plugin-themes` | Platform plugin | No | Theme switcher and appearance configuration (`/api/v1/admin/theme`) |
| `notifications` | `@openrin/plugin-notifications` | Platform plugin | No | Unified notification center: HMAC-SHA256 signed webhooks, alert emails via Queue, and delivery audit logs |
| `mcp` | `@openrin/plugin-mcp` | Platform plugin | No | JSON-RPC `/api/mcp` endpoint exposing tools registered by active plugins |
| `monitors` | `plugins/monitors` | Domain plugin | Yes | HTTP availability targets, Cron + Queue probing, status transition events, and dashboard widget |
| `incidents` | `plugins/incidents` | Domain plugin | No | Automated incident lifecycle from monitor events & inbound alert emails, timeline updates, and admin actions |
| `status-page` | `plugins/status-page` | Domain plugin | Yes | Public SSR status overview (`/`), incident history/details, live pulse fragment, and dynamic SVG badges |
| `status` | `plugins/theme-status` | Theme plugin | No | `Edge Status` minimal operational theme (dark mode, compact view, high-contrast status cards) |

> [!NOTE]
> The 6 plugins in `lockedPlugins` cannot be disabled from the Admin Console so core monitoring and the public status page stay operational; `incidents`, `notifications`, `mcp`, `themes`, and the `status` theme can be toggled or swapped at runtime.

## End-to-End Event & Request Dataflow

```mermaid
flowchart LR
    Cron["Cron Trigger (*/5 * * * *)"] --> Sched["monitors:schedule"]
    Sched --> Queue["TASK_QUEUE (max_batch_size: 1)"]
    Queue --> Probe["monitors:probe HTTP Probe"]
    Probe --> D1["D1 (status_monitors / status_checks)"]
    Probe -->|"monitor:status-changed"| Inc["incidents Auto-Open / Auto-Resolve"]
    Probe -->|"monitor.down / monitor.recovered"| Notif["notifications Queue Delivery"]
    Email["Cloudflare Email Routing"] --> IncEmail["incidents:inbound-alert"]
    IncEmail --> Inc
    Inc -->|"incident.opened / incident.resolved"| Notif
    D1 --> SSR["status-page SSR + /_live/ status:pulse + /badge/*.svg"]
    D1 --> API["REST API (/api/v1/monitors, /api/v1/incidents) & MCP (/api/mcp)"]
```

1. **Scheduled probing via Queue**: Cloudflare Cron triggers `monitors:schedule`, enqueueing one `monitors:probe` job per enabled target onto `TASK_QUEUE`. With `max_batch_size: 1`, each probe runs in its own Worker invocation and fresh 10ms CPU budget (`waitUntil` is never used in production code).
2. **Event-driven incident lifecycle**: When a monitor changes status, `monitors` broadcasts `monitor:status-changed` on the EventBus and dispatches `monitor.down` / `monitor.recovered`. `incidents` listens for that event to auto-open or auto-resolve incidents and emits `incident.opened` / `incident.resolved`.
3. **Inbound alert emails**: The Worker exposes Cloudflare Email Routing's `email()` handler, routing alert messages to `incidents:inbound-alert` to infer severity and link `[monitor:<slug>]` targets.
4. **Edge cache invalidation & live pulse**: Every probe, incident mutation, or resource write bumps `cache.epoch`; the homepage embeds `data-cf-live="status:pulse"` to refresh live counts and UTC timestamp every 15 seconds via `/_live/`.

## Documentation Index

- [Service Monitors (`monitors`)](./monitors.md)
- [Incident Desk (`incidents`)](./incidents.md)
- [Status Page & Badges (`status-page`)](./status-page.md)
- [Status Theme (`theme-status`)](./theme-status.md)

<details>
<summary>Developer Reference: Local Development, Acyclic DAG & rin.config.ts</summary>

### Local Development & Testing

Prerequisites: [Bun](https://bun.sh/) `1.4.5+` and Wrangler `4+`.

```bash
# Install dependencies
bun install

# Apply core D1 kernel migrations locally
bun run db:migrate:local

# Sync plugin manifests and start the local Worker dev server (alias: bun run dev:status)
bun run dev
```

Workspace scripts defined in root `package.json`:

| Command | Underlying Command | Purpose |
| :--- | :--- | :--- |
| `bun run dev` / `bun run dev:status` | `openrin dev` | Start the local Cloudflare Worker & public status page dev server |
| `bun run dev:admin` | `openrin dev --admin` | Start the standalone Admin SPA Vite dev server with HMR |
| `bun run plugins:sync` | `openrin sync` | Re-scan `rin.config.ts` and regenerate `.rin/generated/*` |
| `bun run build` | `openrin build` | Sync plugins, build Admin SPA, and build Worker bundle to `.rin/dist/` |
| `bun run check` | `turbo check && openrin check-i18n` | Run TypeScript typechecking across workspaces and i18n parity checks |
| `bun run lint` / `bun run lint:fix` | `biome check . && openrin check-styles && openrin check-guards` / `biome check --write .` | Run Biome formatting/lint rules, style guards, and code guardrails (or auto-fix with Biome) |
| `bun run test` | `bun test plugins/ tests/` | Run SVG badge unit tests and the full status-profile E2E test suite |
| `bun run db:migrate:local` | `wrangler d1 migrations apply DB --local` | Apply `@openrin/db` core migrations to the local D1 database |
| `bun run deploy` | `openrin deploy` | Build, provision/migrate D1 & Queue, and deploy the Worker |

> **Full-stack E2E verification**: `tests/server/status-profile-e2e.test.ts` runs against an in-memory `bun:sqlite` D1 mock to verify zero-blog isolation (`/api/v1/entries` returns `404`), declarative resource CRUD, Cron → Queue → incident auto-open/auto-resolve, HMAC-SHA256 webhook delivery, inbound email ingestion, SSR + `status:pulse` + SVG badge rendering, MCP tool discovery/execution, and silent isolation after disabling `notifications`.

### Zero-`apps/` Architecture & Acyclic DAG

The repository contains no local `apps/` or `scripts/` directories. Application hosts and runtime wiring are synthesized dynamically by `@openrin/cli` from `rin.config.ts` into `.rin/generated/*` and `.rin/dist/*`, organized as a strictly downward Acyclic DAG:

```mermaid
flowchart TB
    L1["Layer 1: Foundation (@openrin/contracts, jsx, i18n, db, ui, plugin-kernel)"]
    L2["Layer 2: Edge Kernel (@openrin/edge-core)"]
    L3["Layer 3: Runtime & SDKs (@openrin/core, theme-sdk, admin-runtime, admin-ui, server)"]
    L4["Layer 4: Plugin Composition (7 @openrin/plugin-* SDK plugins + 4 plugins/* domain plugins)"]
    L5["Layer 5: Dynamic Hosts (rin.config.ts -> @openrin/cli -> @openrin/web-host & @openrin/admin-app)"]
    L1 --> L2 --> L3 --> L4 --> L5
```

When running `openrin sync` or `openrin build`, `@openrin/cli` reads `rin.config.ts` and each plugin's `rin.plugin.json` to generate:

- `worker-entry.ts`: calls `createWorkerHandler(...)` from `@openrin/web-host`, wiring themes, server/SSR plugins, feature manifests, locked module IDs, and AOT dispatch tables.
- `api-dispatch.ts`: generates `resolveRoutePluginIds`, `isPublicReadPath`, and AOT tables (`API_EVENT_SUBSCRIBERS`, `API_CRON_PLUGIN_IDS`, `API_QUEUE_PLUGIN_IDS`, `API_EMAIL_PLUGIN_IDS`) from `serverCapabilities`.
- `admin-entry.ts` / `admin-plugins.ts`: calls `mountAdminApp(...)` from `@openrin/admin-app` to mount the Vue 3 Admin SPA and plugin UI slots.
- `server-plugins.ts` / `ssr-plugins.ts` / `main.less`: statically bundles plugin entrypoints and stylesheets for Cloudflare Workers `no_bundle: true` ESModule deployment.

Because no blog plugins are included, blog endpoints such as `/api/v1/entries` are genuinely absent at runtime (`404`).

### `rin.config.ts` Composition

```ts
import { defineRinAppConfig } from "@openrin/cli";

export default defineRinAppConfig({
  adminTitle: "Edge Status Admin",
  plugins: [
    "@openrin/plugin-admin-console",
    "@openrin/plugin-auth",
    "@openrin/plugin-renderer-jsx",
    "@openrin/plugin-themes",
    "@openrin/plugin-notifications",
    "@openrin/plugin-modules",
    "@openrin/plugin-mcp",
    "plugins/theme-status",
    "plugins/monitors",
    "plugins/incidents",
    "plugins/status-page",
  ],
  lockedPlugins: ["admin-console", "auth", "renderer-jsx", "modules", "monitors", "status-page"],
});
```

</details>
