# Incident Desk

The `incidents` plugin (package `@openrin/plugin-incidents`, directory `plugins/incidents`) implements the full incident lifecycle for OpenRin Stats. It automates incident creation and recovery from `monitors` probe transitions, ingests external alert emails via Cloudflare Email Routing, and provides manual triage through a declarative Admin Resource UI and MCP tools.

## Purpose & Architecture

### Directory Layout

```text
plugins/incidents/
├── rin.plugin.json               # Plugin manifest (Manifest v2) declaring routes, events & services
├── package.json
└── src/
    ├── migrations.ts             # D1 migrations (status_incidents, status_incident_updates)
    ├── server.ts                 # Server plugin entrypoint: EventBus, Email, Notifier, Resource, MCP
    └── server/
        ├── email-parser.ts       # Bounded (16 KiB) alert email parser, severity & monitor tag matcher
        ├── mcp-tools.ts          # MCP tools (list_incidents, create_incident, resolve_incident)
        ├── repository.ts         # D1 primitives (openIncident, resolveIncidentById) & column lists
        ├── resource-schema.ts    # Declarative admin form fields (basic + advanced)
        ├── resource.ts           # AdminResourceSpec adapter & acknowledge/resolve actions
        └── routes-public.ts      # Public read routes (GET /v1/incidents, GET /v1/incidents/:id)
```

> **Zero custom frontend code**: `incidents` ships no `src/admin.ts` or Vue files. By registering an `AdminResourceSpec` (`incidents/events`), `@openrin/admin-app` automatically renders a localized management table with severity/status badges, filters, forms, and bulk actions.

### Automated Lifecycle Flows

1. **Monitor event subscription (`monitor:status-changed`)**:
   - On `ev.currentStatus === "down"`: checks whether any unresolved incident already exists for `monitor_slug` to prevent duplicates. If none is active, calls `openIncident` with `severity: "critical"`, `source: "monitor"`, title `${ev.name} is down`, and an initial `investigating` update (`Automated alert: <summary>`), bumps `cache.epoch`, and emits `incident:opened` + `notifier.notify("incident.opened", ...)`.
   - On `ev.currentStatus === "operational"`: queries for an active incident matching `monitor_slug = ev.slug AND source = 'monitor' AND status != 'resolved'` (intentionally preserving manual or email-created incidents). Calls `resolveIncidentById` with `Monitor <name> recovered (<latencyMs> ms).`, bumps `cache.epoch`, and emits `incident:resolved` + `notifier.notify("incident.resolved", ...)`.

2. **Inbound alert email ingestion (`src/server/email-parser.ts`)**:
   - Registers `email.register("incidents:inbound-alert", ...)` to handle Cloudflare Email Routing deliveries.
   - Reads at most **16 KiB** (`MAX_EMAIL_BYTES = 16 * 1024`) from `message.raw` via `readBoundedText` so oversized attachments cannot exhaust Worker memory.
   - **Subject & sender**: reads the `subject` header (truncated to 200 chars, fallback `"Inbound Alert"`) and `from` (fallback `"unknown@localhost"`).
   - **Body snippet**: slices past `\r\n\r\n` or `\n\n`, normalizes line endings to `\n`, and truncates to 600 chars.
   - **Severity inference (`inferSeverity(subject)`)**:
     - Contains `critical`, `p0`, or `outage` (case-insensitive) → `critical`
     - Contains `minor`, `warn`, or `degraded` (case-insensitive) → `minor`
     - Everything else → `major`
   - **Monitor linking**: scans `${subject}\n${summary}` with `/\[monitor:([a-z0-9-]+)\]/i` and stores the lowercased capture in `monitor_slug`.

## Manifest & Capabilities

`plugins/incidents/rin.plugin.json`:

```json
{
  "manifestVersion": 2,
  "id": "incidents",
  "kind": "plugin",
  "name": "Incident Desk",
  "version": "1.0.0",
  "defaultEnabled": true,
  "server": "./src/server.ts",
  "migrations": "./src/migrations.ts",
  "serverCapabilities": {
    "routes": ["/v1/incidents", "/v1/admin/incidents"],
    "publicReadRoutes": ["/v1/incidents"],
    "events": ["monitor:status-changed"],
    "services": ["resources", "email", "mcp", "notifier"]
  }
}
```

Dependency injection & AOT dispatch:

- **`inject.required`**: `["router", "db", "settings"]`
- **`inject.optional`**: `["email", "mcp", "resources", "notifier"]`
- **`@openrin/cli` wiring**: maps `incidents` into `API_EVENT_SUBSCRIBERS["monitor:status-changed"]` and `API_EMAIL_PLUGIN_IDS` for targeted Worker cold-start execution.

## Database Schema & Migrations

Defined in `src/migrations.ts` (`0001_init_incidents.sql`), owning `status_incidents` and `status_incident_updates`.

### `status_incidents`

| Column | Type | Default / Constraint | Description |
| :--- | :--- | :--- | :--- |
| `id` | `INTEGER` | `PRIMARY KEY AUTOINCREMENT` | Primary key |
| `title` | `TEXT` | `NOT NULL` | Incident title |
| `severity` | `TEXT` | `'major' NOT NULL` | Severity level: `critical` \| `major` \| `minor` |
| `status` | `TEXT` | `'investigating' NOT NULL` | Lifecycle status: `investigating` \| `identified` \| `monitoring` \| `resolved` |
| `source` | `TEXT` | `'manual' NOT NULL` | Origin: `manual` \| `monitor` \| `email` \| `mcp` |
| `monitor_slug` | `TEXT` | `NULL` | Optional linked monitor slug |
| `summary` | `TEXT` | `'' NOT NULL` | Impact summary |
| `reporter_email` | `TEXT` | `NULL` | Sender email for inbound alerts or manual reporter |
| `started_at` | `TEXT` | ISO-8601 UTC | Incident start timestamp |
| `resolved_at` | `TEXT` | `NULL` | Resolution timestamp (`NULL` while active) |
| `created_at` / `updated_at` | `TEXT` | ISO-8601 UTC | Creation and update timestamps |

Indexes: `status_incidents_status_idx (status, started_at DESC)`, `status_incidents_monitor_idx (monitor_slug, status)`.

### `status_incident_updates`

| Column | Type | Default / Constraint | Description |
| :--- | :--- | :--- | :--- |
| `id` | `INTEGER` | `PRIMARY KEY AUTOINCREMENT` | Primary key |
| `incident_id` | `INTEGER` | `NOT NULL REFERENCES status_incidents(id) ON DELETE CASCADE` | Foreign key to `status_incidents.id` |
| `status` | `TEXT` | `NOT NULL` | Incident status at the time of the update |
| `message` | `TEXT` | `NOT NULL` | Timeline entry message |
| `created_at` | `TEXT` | ISO-8601 UTC | Update timestamp |

Index: `status_incident_updates_inc_idx (incident_id, id ASC)`.

## REST API, Declarative Admin Resource, MCP Tools & Notification Events

### Public REST API

| Method & Route | Auth | Cache-Control | Response |
| :--- | :--- | :--- | :--- |
| `GET /v1/incidents` (mounted at `/api/v1/incidents`) | Public read | `public, max-age=15, s-maxage=30, stale-while-revalidate=60` | Returns `{ items }` (up to 50 incidents ordered by `started_at DESC, id DESC`). Falls back to `{ items: [] }` on missing table. |
| `GET /v1/incidents/:id` | Public read | Default | Validates positive integer `id` (`400 BAD_REQUEST` if invalid, `404 NOT_FOUND` if missing). Returns `{ incident, updates }` with timeline `updates` ordered `id ASC`. |

### Declarative Admin Resource (`incidents/events`)

Registered via `resources.register("incidents", createIncidentResourceSpec(...))` at `/v1/admin/resources/incidents/events` with `permission: "site:manage"`, `icon: "alert-triangle"`, `navOrder: 20`:

- **Search & filters**: searches `title`, `summary`, and `monitor_slug`; filters by `status` (4 options) and `severity` (3 options).
- **Mutation side effects**:
  - `create`: defaults `source` to `"manual"` and empty `summary` to `title`, sets `started_at` (and `resolved_at` when created directly as `resolved`), bumps `cache.epoch`, and emits `incident.resolved` or `incident.opened`.
  - `update`: populates `resolved_at` and emits `incident.resolved` when transitioning to `resolved`; clears `resolved_at` if reopened.
- **Form fields (`INCIDENT_FORM_FIELDS`)**:
  - Primary: `title` (required), `severity`, `status`, `summary` (`textarea`).
  - Advanced (`section: "advanced"`): `monitor_slug`, `source`, `reporter_email`.
- **Custom Actions**:
  - `acknowledge` (`scope: "both"`): updates selected `investigating` incidents to `identified` in chunks of 80 (`chunkArray(ids, 80)`).
  - `resolve` (`scope: "both"`, confirmation `"Mark the selected incident(s) as resolved?"`): resolves each selected incident via `resolveIncidentById` with `"Marked resolved from admin console."` and emits `incident:resolved` + `incident.resolved`.

### MCP Tools

Defined in `src/server/mcp-tools.ts`:

| Tool Name | Mutating | Permissions | Input Schema | Behavior |
| :--- | :--- | :--- | :--- | :--- |
| `list_incidents` | `false` | None | `{}` | Lists up to 50 recent incidents (`{ items }`) |
| `create_incident` | `true` | `site:manage` | `{ title: string, severity?: "critical"\|"major"\|"minor", summary?: string, monitorSlug?: string }` (`title` required) | Opens an incident with `source: "mcp"` and initial timeline `"Opened via MCP tool."`, bumps cache epoch, emits `incident.opened` |
| `resolve_incident` | `true` | `site:manage` | `{ id: integer, message?: string }` (`id` required) | Resolves an active incident (default message `"Resolved via MCP tool."`), bumps cache epoch, emits `incident.resolved`; returns `isError: true` if not active |

### EventBus & Notification Events

Every open/resolve transition broadcasts `incident:opened` or `incident:resolved` (with `IncidentRow`) on the EventBus and notifies registered channels via `notifier`:

#### `incident.opened`

- **Template variables**: `siteName`, `title`, `content`, `severity`, `source`, `monitorSlug`, `status` (plus built-in `timestamp`)
- **`defaultTemplate`**:
  - `subject`: `[{{siteName}}] Incident opened: {{title}}`
  - `body`:
    ```text
    Incident: {{title}}
    Summary: {{content}}
    Status: {{status}}
    Time: {{timestamp}}
    ```
- **`samplePayload`**:
  ```json
  {
    "title": "Main API is down",
    "summary": "HTTP 503 returned from edge probe",
    "severity": "critical",
    "source": "monitor",
    "monitorSlug": "main-api",
    "status": "investigating"
  }
  ```

#### `incident.resolved`

- **Template variables**: `siteName`, `title`, `content`, `severity`, `source`, `monitorSlug`, `status` (plus `timestamp`)
- **`defaultTemplate`**:
  - `subject`: `[{{siteName}}] Incident resolved: {{title}}`
  - `body`:
    ```text
    Incident resolved: {{title}}
    Summary: {{content}}
    Time: {{timestamp}}
    ```
- **`samplePayload`**:
  ```json
  {
    "title": "Main API is down",
    "summary": "Service recovered and latency normalized",
    "severity": "critical",
    "source": "monitor",
    "monitorSlug": "main-api",
    "status": "resolved"
  }
  ```

## Extension & Customization Examples

### 1. Routing External Alert Emails via Cloudflare Email Routing

Bind an Email Routing address (e.g., `alerts@status.example.com`) to the `rin-stats` Worker. Any monitoring tool (Sentry, Alertmanager, Cloudflare Notifications) can control severity and link a monitor via the subject/body:

```text
From: alerts@sentry.io
To: alerts@status.example.com
Subject: [CRITICAL] Redis connection pool exhausted [monitor:core-api]

Connection pool saturated at 100% in APAC region.
```

`parseInboundAlertEmail` parses this into `severity: "critical"`, `source: "email"`, and `monitor_slug: "core-api"`.

### 2. Subscribing an HMAC-SHA256 Signed Webhook Channel

Use `@openrin/plugin-notifications` to receive signed webhooks (`x-rin-event` and `x-rin-signature: sha256=<hex>`) whenever incidents open or resolve:

```bash
curl -X POST "https://status.example.com/api/v1/admin/notifications/channels" \
  -H "Authorization: Bearer <ACCESS_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Ops Pager",
    "providerId": "webhook",
    "events": ["incident.opened", "incident.resolved"],
    "config": {
      "url": "https://hooks.example.com/alert",
      "secret": "whsec_replace_me"
    },
    "enabled": true
  }'
```

### 3. Reacting to `incident:opened` in a Custom Plugin

Declare `"events": ["incident:opened", "incident:resolved"]` in your plugin's `rin.plugin.json`, then subscribe in `server.ts`:

```ts
import { defineServerPlugin } from "@openrin/plugin-kernel/server";

export default defineServerPlugin({
  id: "issue-sync",
  name: "Issue Tracker Sync",
  description: "Mirror critical incidents into an external issue tracker",
  apply(ctx) {
    ctx.on("incident:opened", async (raw) => {
      const incident = raw as { id: number; title: string; severity: string; summary: string };
      if (incident.severity !== "critical") return;
      // Enqueue an async sync job onto TASK_QUEUE (avoid waitUntil)
    });
  },
});
```
