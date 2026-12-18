# Service Monitors

The `monitors` plugin (package `@openrin/plugin-monitors`, directory `plugins/monitors`) is the core probing engine of OpenRin Stats. It manages HTTP availability targets in D1, schedules edge probes through Cloudflare Cron and Queues, records rolling check history, broadcasts status transition events, and contributes both a declarative Admin CRUD resource and a Vue 3 dashboard widget.

## Purpose & Architecture

### Directory Layout

```text
plugins/monitors/
├── rin-plugin.json                  # Plugin manifest (Manifest v2) & serverCapabilities
├── package.json
└── src/
    ├── migrations.ts                # D1 schema migrations (status_monitors, status_checks)
    ├── server.ts                    # Server plugin entrypoint: service, Cron/Queue, notifier, MCP
    ├── admin.ts                     # Admin SPA plugin entrypoint: dashboard widget slot
    ├── admin/
    │   └── MonitorOverviewWidget.vue # Vue 3 dashboard overview card
    └── server/
        ├── probe.ts                 # HTTP probe executor & status classification
        ├── repository.ts            # D1 queries, unique slug generator & public list aggregator
        ├── resource-schema.ts       # Declarative admin form fields (basic + advanced sections)
        ├── resource.ts              # AdminResourceSpec adapter & custom probe-now action
        └── routes-public.ts         # Public read route (GET /v1/monitors)
```

### Probe Execution Lifecycle (`executeMonitorProbe`)

`executeMonitorProbe(db, monitor, fetchImpl)` in `src/server/probe.ts` performs a single availability check:

1. **Parameter clamping**: `timeout_ms` is clamped to `[500, 30_000]` ms (default `5000`), `method` is uppercased (default `GET`), and `expected_status` defaults to `200`.
2. **Edge HTTP fetch**: Calls `fetchImpl(monitor.url, ...)` with `redirect: "follow"`, `signal: AbortSignal.timeout(timeoutMs)`, and `User-Agent: Rin-Edge-Status/1.0`. Once headers arrive, `res.body?.cancel()` immediately discards the response body stream to save memory.
3. **Status classification**:
   - `res.status === expected_status` and `elapsed < timeoutMs * 0.7` → `operational`
   - `res.status === expected_status` and `elapsed >= timeoutMs * 0.7` → `degraded`
   - Unexpected status code → `down` with `error = "Unexpected HTTP <actual> (expected <expected>)"`
   - Network failure or timeout → `down` with `error` set to the thrown message
4. **Atomic D1 batch & retention**: Executes a single `db.batch([...])` transaction that inserts the new row into `status_checks`, updates `status_monitors` with the latest status/latency/status code/error/timestamp, and prunes older rows in `status_checks` so each monitor retains at most the **90 most recent checks**.

### Cross-Plugin Service & Admin UI Extension

- **Kernel service**: `server.ts` augments `@openrin/plugin-kernel` `Services` and provides `monitors`:
  ```ts
  export interface MonitorsServiceApi {
    probeMonitor(idOrSlug: string | number): Promise<ProbeOutcome | null>;
  }
  ```
- **Dashboard widget**: `src/admin.ts` registers `MonitorOverviewWidget.vue` in the `dashboard:widgets` slot (`id: "monitors-overview"`, `order: 5`). The component queries `/api/v1/monitors`, summarizes Operational / Degraded / Down counts and average latency, and links directly to `/resources/monitors/targets`.

## Manifest & Capabilities

`plugins/monitors/rin-plugin.json`:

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

Dependency injection & background handlers:

- **`inject.required`**: `["router", "db", "settings"]`
- **`inject.optional`**: `["cron", "queue", "mcp", "resources", "notifier"]`
- **Cron (`monitors:schedule`)**: Selects all enabled monitors (`enabled = 1 ORDER BY id ASC`). When `queue` is available, enqueues `{ type: "monitors:probe", data: { monitorId: monitor.id } }` per monitor; otherwise falls back to inline `executeMonitorProbe` execution.
- **Queue (`monitors:probe`)**: Loads the monitor by `monitorId`, skips if missing or disabled, executes `executeMonitorProbe`, bumps `cache.epoch`, and invokes `emitStatusChange`.

## Database Schema & Migrations

Defined in `src/migrations.ts` (`0001_init_monitors.sql`), owning `status_monitors` and `status_checks`.

### `status_monitors`

| Column | Type | Default / Constraint | Description |
| :--- | :--- | :--- | :--- |
| `id` | `INTEGER` | `PRIMARY KEY AUTOINCREMENT` | Primary key |
| `slug` | `TEXT` | `NOT NULL UNIQUE` | Unique slug used for `/badge/:slug.svg` and incident linking |
| `name` | `TEXT` | `NOT NULL` | Display name |
| `url` | `TEXT` | `NOT NULL` | Target HTTP(S) URL |
| `method` | `TEXT` | `'GET' NOT NULL` | HTTP method (`GET` or `HEAD` in the admin form) |
| `expected_status` | `INTEGER` | `200 NOT NULL` | Expected HTTP status code |
| `timeout_ms` | `INTEGER` | `5000 NOT NULL` | Request timeout in ms (clamped to `500`–`30000` at runtime) |
| `interval_sec` | `INTEGER` | `60 NOT NULL` | Target check interval metadata in seconds |
| `group_name` | `TEXT` | `'Core' NOT NULL` | Group heading on the public status page |
| `enabled` | `INTEGER` | `1 NOT NULL` | Periodic probing flag (`1` enabled, `0` disabled) |
| `status` | `TEXT` | `'unknown' NOT NULL` | Current state: `unknown` \| `operational` \| `degraded` \| `down` |
| `last_latency_ms` | `INTEGER` | `NULL` | Most recent probe latency in milliseconds |
| `last_status_code` | `INTEGER` | `NULL` | Most recent HTTP response status code |
| `last_error` | `TEXT` | `NULL` | Most recent probe failure reason |
| `last_checked_at` | `TEXT` | `NULL` | ISO-8601 UTC timestamp of the latest probe |
| `created_at` / `updated_at` | `TEXT` | ISO-8601 UTC | Creation and last update timestamps |

Index: `status_monitors_enabled_idx (enabled, group_name, id)`.

### `status_checks`

| Column | Type | Default / Constraint | Description |
| :--- | :--- | :--- | :--- |
| `id` | `INTEGER` | `PRIMARY KEY AUTOINCREMENT` | Primary key |
| `monitor_id` | `INTEGER` | `NOT NULL REFERENCES status_monitors(id) ON DELETE CASCADE` | Foreign key to `status_monitors.id` |
| `status` | `TEXT` | `NOT NULL` | Probe status recorded for this sample |
| `status_code` | `INTEGER` | `NULL` | HTTP response status code |
| `latency_ms` | `INTEGER` | `NOT NULL` | Elapsed probe latency in milliseconds |
| `error` | `TEXT` | `NULL` | Error message if probe failed |
| `checked_at` | `TEXT` | ISO-8601 UTC | Probe timestamp |

Index: `status_checks_monitor_time_idx (monitor_id, id DESC)`. Automatically capped at 90 rows per monitor.

## REST API, Declarative Admin Resource, MCP Tools & Notification Events

### Public REST API

| Method & Route | Auth | Cache-Control | Response |
| :--- | :--- | :--- | :--- |
| `GET /v1/monitors` (mounted at `/api/v1/monitors`) | Public read | `public, max-age=15, s-maxage=30, stale-while-revalidate=60` | Returns `{ items }` for enabled monitors ordered by `group_name ASC, id ASC`. Each item includes `uptimePct` (1-decimal percentage over up to 30 recent checks where `status !== "down"`, defaulting to `100`) and `recentChecks` (oldest-to-newest, up to 30 samples per monitor derived from the latest 600 global checks). Gracefully falls back to `{ items: [] }` if tables are missing. |

### Declarative Admin Resource (`monitors/targets`)

Registered via `resources.register("monitors", createMonitorResourceSpec(...))`, exposed at `/v1/admin/resources/monitors/targets`, guarded by `permission: "site:manage"` (`icon: "activity"`, `navOrder: 10`):

- **CRUD adapter (`EdgeD1Driver`)**:
  - `list`: supports search across `name`, `slug`, `url`, `group_name`, status filtering (`operational`, `degraded`, `down`, `unknown`), sorting, and boolean normalization for `enabled`.
  - `create`: auto-generates a unique slug via `generateUniqueMonitorSlug(db, name)` (`-2`..`-50` or base36 timestamp fallback), coerces `enabled` to `0/1`, inserts into D1, and bumps `cache.epoch`.
  - `update`: allows updating `name`, `url`, `group_name`, `method`, `expected_status`, `timeout_ms`, `interval_sec`, and `enabled` (`slug` is immutable on update to keep badge URLs stable), then bumps `cache.epoch`.
  - `remove`: deletes the monitor row (cascading to `status_checks`) and bumps `cache.epoch`.
- **Form layout (`MONITOR_FORM_FIELDS`)**:
  - Primary fields: `name` (required), `url` (required), `enabled` (default `true`).
  - Advanced section (`section: "advanced"`): `group_name` (default `"Core"`), `method` (`GET` / `HEAD`), `expected_status` (default `200`), `timeout_ms` (default `5000`), `interval_sec` (default `60`).
- **Custom Action**:
  - `probe-now` (`scope: "both"`, label `Probe Now`): runs `probeByIdOrSlug` for each selected monitor ID and returns `{ updated }`.

### MCP Tools

| Tool Name | Mutating | Permissions | Input Schema | Output |
| :--- | :--- | :--- | :--- | :--- |
| `list_monitors` | `false` | None | `{}` | `{ items }` with latest status, latency, uptime, and recent checks |
| `probe_monitor` | `true` | `site:manage` | `{ target: string }` (required numeric ID or slug) | `ProbeOutcome` (`mutated: true`), or `isError: true` if not found |

### EventBus & Notification Events

Whenever `outcome.changed === true`, `emitStatusChange` executes:

1. **Internal EventBus**: `ctx.emit.parallel("monitor:status-changed", outcome)` with full `ProbeOutcome` payload (`monitorId`, `slug`, `name`, `previousStatus`, `currentStatus`, `changed`, `statusCode`, `latencyMs`, `error`, `checkedAt`).
2. **Notifier events** (registered via `notifier.registerEvent`):

#### `monitor.down`

- **Trigger**: `outcome.changed && outcome.currentStatus === "down"`
- **Template variables**: `siteName`, `title`, `content`, `url`, `monitorSlug`, `statusCode`, `latencyMs` (plus built-in `timestamp`)
- **`defaultTemplate`**:
  - `subject`: `[{{siteName}}] Monitor down: {{title}}`
  - `body`:
    ```text
    Monitor: {{title}}
    Details: {{content}}
    URL: {{url}}
    Time: {{timestamp}}
    ```
- **`samplePayload`**:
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

#### `monitor.recovered`

- **Trigger**: `outcome.changed && outcome.previousStatus === "down" && outcome.currentStatus === "operational"`
- **Template variables**: `siteName`, `title`, `content`, `url`, `monitorSlug`, `statusCode`, `latencyMs` (plus `timestamp`)
- **`defaultTemplate`**:
  - `subject`: `[{{siteName}}] Monitor recovered: {{title}}`
  - `body`:
    ```text
    Monitor: {{title}} is back online.
    Details: {{content}}
    URL: {{url}}
    Time: {{timestamp}}
    ```
- **`samplePayload`**:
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

## Extension & Customization Examples

### 1. Triggering an On-Demand Probe from Another Plugin

Because `monitors` provides a typed `monitors` service on the plugin kernel, any server plugin can invoke `probeMonitor`:

```ts
import { defineServerPlugin } from "@openrin/plugin-kernel/server";

export default defineServerPlugin({
  id: "deploy-verifier",
  name: "Deploy Verifier",
  description: "Verify service health immediately after a deploy hook",
  inject: { required: ["router"], optional: ["monitors"] },
  apply(ctx) {
    const monitors = ctx.service("monitors");
    // Inside a route or queue handler:
    // const outcome = await monitors?.probeMonitor("core-api");
  },
});
```

### 2. Subscribing to `monitor:status-changed`

Declare `"serverCapabilities": { "events": ["monitor:status-changed"] }` in your plugin's `rin-plugin.json` (so `@openrin/cli` wires AOT dispatch), then subscribe in `server.ts`:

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

### 3. Provisioning a Monitor via the Declarative Resource API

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
