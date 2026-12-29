# Service Monitors

The `monitors` plugin (`@openrin/plugin-monitors`) is the core probing engine of OpenRin Stats. It schedules edge HTTP(S) availability checks via Cloudflare Cron and Queues, keeps the **90 most recent** checks per target, renders a dashboard overview widget, and drives automated alerts and incident creation on state transitions.

## Status Classification Rules

Each probe runs with a clamped timeout of `500`–`30000` ms (default `5000ms`), `User-Agent: Rin-Edge-Status/1.0`, `redirect: "manual"` (max 3 hops, re-validating each redirect target), and immediately cancels the response body stream once headers arrive:

| Status | Condition |
| :--- | :--- |
| `operational` | HTTP status matches `expected_status` and elapsed time `< timeout_ms * 0.7` |
| `degraded` | HTTP status matches `expected_status` and elapsed time `>= timeout_ms * 0.7` |
| `down` | Unexpected status code (`Unexpected HTTP <actual> (expected <expected>)`), network failure, or timeout |
| `unknown` | Newly created target that has not been probed yet |

## Managing Monitors in Admin

The plugin adds two entrypoints to the Admin Console:

- **Dashboard widget**: Summarizes Operational / Degraded / Down counts and average latency on the dashboard home screen, with a direct link to the targets list.
- **Monitor targets table** (`/admin/resources/monitors/targets`, requires `site:manage`): Supports full-text search (`name`, `slug`, `url`, `group_name`), status filtering, and sorting.

### Form Fields

| Section | Field | Default | Notes |
| :--- | :--- | :--- | :--- |
| Primary | `name` *(required)* | — | Display name; auto-generates a unique `slug` on create (`slug` stays immutable on update to protect badge URLs) |
| Primary | `url` *(required)* | — | Target HTTP(S) URL |
| Primary | `enabled` | `true` | Enable or pause periodic probing |
| Advanced | `group_name` | `"Core"` | Group heading on the public status page |
| Advanced | `method` | `"GET"` | HTTP method (`GET` / `HEAD`) |
| Advanced | `expected_status` | `200` | Expected HTTP status code |
| Advanced | `timeout_ms` | `5000` | Per-probe timeout in ms (clamped to `500`–`30000` at runtime) |
| Advanced | `interval_sec` | `60` | Desired interval metadata (actual schedule is controlled by the Worker Cron trigger) |

### On-Demand Probing & Provisioning via API

- **Probe Now**: Select one or more targets in Admin and run the **Probe Now** action to execute an immediate check and refresh edge caches.
- **Create via REST API**:

```bash
curl -X POST "https://status.example.com/api/v1/admin/resources/monitors/targets" \
  -H "Authorization: Bearer <ACCESS_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Core API",
    "url": "https://api.example.com/health",
    "method": "GET",
    "expected_status": 200,
    "timeout_ms": 3000,
    "group_name": "Production",
    "enabled": true
  }'
```

## API, MCP Tools & Notification Events

### REST Endpoints

| Method & Route | Auth | Cache-Control | Purpose |
| :--- | :--- | :--- | :--- |
| `GET /api/v1/monitors` | Public read | `public, max-age=15, s-maxage=30, stale-while-revalidate=60` | Returns enabled monitors `{ items }` with `uptimePct` and up to 30 `recentChecks` (gracefully falls back to `{ items: [] }` if tables are missing) |
| `/api/v1/admin/resources/monitors/targets` | `site:manage` | Uncached | Declarative CRUD and `probe-now` custom action |

### MCP Tools

| Tool Name | Mutating | Permissions | Input Schema | Output |
| :--- | :--- | :--- | :--- | :--- |
| `list_monitors` | `false` | None | `{}` | `{ items }` with latest status, latency, uptime, and recent checks |
| `probe_monitor` | `true` | `site:manage` | `{ target: string }` (numeric ID or `slug`) | `ProbeOutcome`, or `isError: true` if not found |

### Notification Events

Whenever a monitor changes state, the plugin emits `monitor:status-changed` on the EventBus and dispatches notifier events:

| Event | Trigger | Default Subject |
| :--- | :--- | :--- |
| `monitor.down` | Transition to `down` | `[{{siteName}}] Monitor down: {{title}}` |
| `monitor.recovered` | Transition from `down` to `operational` | `[{{siteName}}] Monitor recovered: {{title}}` |

Available template variables: `siteName`, `title`, `content`, `url`, `monitorSlug`, `statusCode`, `latencyMs`, and built-in `timestamp`.

<details>
<summary>Developer Reference: Manifest, SQL Schema, DI Service & Extensions</summary>

### Manifest & Capabilities (`plugins/monitors/rin.plugin.json`)

```json
{
  "manifestVersion": 2,
  "id": "monitors",
  "kind": "plugin",
  "name": "Service Monitors",
  "version": "1.0.0",
  "defaultEnabled": true,
  "server": "./src/server.ts",
  "admin": "./src/admin.ts",
  "migrations": "./src/migrations.ts",
  "serverCapabilities": {
    "routes": ["/v1/monitors", "/v1/admin/monitors"],
    "publicReadRoutes": ["/v1/monitors"],
    "services": ["resources", "cron", "queue", "mcp", "notifier"]
  }
}
```

- **`inject.required`**: `["router", "db", "settings"]`
- **`inject.optional`**: `["cron", "queue", "mcp", "resources", "notifier"]`
- **Cron (`monitors:schedule`)**: Selects enabled monitors; enqueues `{ type: "monitors:probe", data: { monitorId } }` when `queue` is bound, otherwise runs `executeMonitorProbe` inline.
- **Queue (`monitors:probe`)**: Verifies the monitor exists and is enabled, executes the probe, bumps `cache.epoch`, and invokes `emitStatusChange`.
- **Dashboard widget slot**: `src/admin.ts` registers `MonitorOverviewWidget.vue` under `dashboard:widgets` (`id: "monitors-overview"`, `order: 5`).

### Atomic Write & Retention

`executeMonitorProbe(db, monitor, fetchImpl)` commits a single `db.batch([...])` transaction to insert into `status_checks`, update `status_monitors`, and prune history so each monitor retains at most **90 checks**.

### Database Schema (`0001_init_monitors.sql`)

#### `status_monitors`

| Column | Type | Default / Constraint | Description |
| :--- | :--- | :--- | :--- |
| `id` | `INTEGER` | `PRIMARY KEY AUTOINCREMENT` | Primary key |
| `slug` | `TEXT` | `NOT NULL UNIQUE` | Unique slug used for `/badge/:slug.svg` and incident linking |
| `name` | `TEXT` | `NOT NULL` | Display name |
| `url` | `TEXT` | `NOT NULL` | Target HTTP(S) URL |
| `method` | `TEXT` | `'GET' NOT NULL` | HTTP method (`GET` / `HEAD`) |
| `expected_status` | `INTEGER` | `200 NOT NULL` | Expected HTTP status code |
| `timeout_ms` | `INTEGER` | `5000 NOT NULL` | Request timeout in ms (clamped to `500`–`30000`) |
| `interval_sec` | `INTEGER` | `60 NOT NULL` | Target check interval metadata in seconds |
| `group_name` | `TEXT` | `'Core' NOT NULL` | Group heading on the public status page |
| `enabled` | `INTEGER` | `1 NOT NULL` | Periodic probing flag (`1` / `0`) |
| `status` | `TEXT` | `'unknown' NOT NULL` | Current state: `unknown` \| `operational` \| `degraded` \| `down` |
| `last_latency_ms` | `INTEGER` | `NULL` | Most recent probe latency in milliseconds |
| `last_status_code` | `INTEGER` | `NULL` | Most recent HTTP response status code |
| `last_error` | `TEXT` | `NULL` | Most recent probe failure reason |
| `last_checked_at` | `TEXT` | `NULL` | ISO-8601 UTC timestamp of the latest probe |
| `created_at` / `updated_at` | `TEXT` | ISO-8601 UTC | Creation and last update timestamps |

Index: `status_monitors_enabled_idx (enabled, group_name, id)`.

#### `status_checks`

| Column | Type | Default / Constraint | Description |
| :--- | :--- | :--- | :--- |
| `id` | `INTEGER` | `PRIMARY KEY AUTOINCREMENT` | Primary key |
| `monitor_id` | `INTEGER` | `NOT NULL REFERENCES status_monitors(id) ON DELETE CASCADE` | Foreign key to `status_monitors.id` |
| `status` | `TEXT` | `NOT NULL` | Probe status recorded for this sample |
| `status_code` | `INTEGER` | `NULL` | HTTP response status code |
| `latency_ms` | `INTEGER` | `NOT NULL` | Elapsed probe latency in milliseconds |
| `error` | `TEXT` | `NULL` | Error message if probe failed |
| `checked_at` | `TEXT` | ISO-8601 UTC | Probe timestamp |

Index: `status_checks_monitor_time_idx (monitor_id, id DESC)`.

### Kernel Service & Sample Notification Payloads

`server.ts` provides a typed `monitors` service on the plugin kernel:

```ts
export interface MonitorsServiceApi {
  probeMonitor(idOrSlug: string | number): Promise<ProbeOutcome | null>;
}
```

#### Sample `samplePayload` Objects

`monitor.down`:

```json
{
  "title": "Main API",
  "summary": "HTTP 503 (412 ms)",
  "url": "https://api.example.com/health",
  "monitorSlug": "main-api",
  "statusCode": 503,
  "latencyMs": 412
}
```

`monitor.recovered`:

```json
{
  "title": "Main API",
  "summary": "HTTP 200 (84 ms)",
  "url": "https://api.example.com/health",
  "monitorSlug": "main-api",
  "statusCode": 200,
  "latencyMs": 84
}
```

### Triggering Probes or Subscribing to Transitions

```ts
import { defineServerPlugin } from "@openrin/plugin-kernel/server";

export default defineServerPlugin({
  id: "deploy-verifier",
  name: "Deploy Verifier",
  description: "Verify service health immediately after a deploy hook",
  inject: { required: ["router"], optional: ["monitors"] },
  apply(ctx) {
    const monitors = ctx.service("monitors");
    // const outcome = await monitors?.probeMonitor("core-api");
  },
});
```

To subscribe to `monitor:status-changed`, declare `"serverCapabilities": { "events": ["monitor:status-changed"] }` in your plugin's `rin.plugin.json`:

```ts
import { defineServerPlugin } from "@openrin/plugin-kernel/server";

export default defineServerPlugin({
  id: "sla-reporter",
  name: "SLA Reporter",
  description: "Forward monitor state transitions to external telemetry",
  apply(ctx) {
    ctx.on("monitor:status-changed", async (raw) => {
      const ev = raw as { slug: string; previousStatus: string; currentStatus: string; latencyMs: number };
      if (ev.currentStatus === "degraded") {
        console.log(`[SLA] ${ev.slug} degraded at ${ev.latencyMs}ms`);
      }
    });
  },
});
```

</details>
