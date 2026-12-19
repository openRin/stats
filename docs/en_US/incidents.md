# Incident Desk

The `incidents` plugin (`@openrin/plugin-incidents`) manages the full incident lifecycle in OpenRin Stats: it auto-opens and auto-resolves incidents from `monitors` probe transitions, ingests external alert emails via Cloudflare Email Routing, and supports manual triage in the Admin Console or via MCP tools.

## Auto-Open & Auto-Resolve Rules

Subscribing to `monitor:status-changed` from `monitors`:

- **Auto-open** (`currentStatus === "down"`): If no unresolved incident exists for the same `monitor_slug`, opens a `severity: "critical"`, `source: "monitor"` incident titled `${ev.name} is down` with an initial `investigating` timeline update, bumps `cache.epoch`, and dispatches `incident.opened`.
- **Auto-resolve** (`currentStatus === "operational"`): Only resolves active incidents with `source = 'monitor'` (**never closing** manual or email-created incidents), appends a recovery timeline entry, bumps `cache.epoch`, and dispatches `incident.resolved`.

## Routing External Alert Emails (Cloudflare Email Routing)

Bind an Email Routing address (e.g., `alerts@status.example.com`) to the `rin-stats` Worker. Monitoring tools like Sentry, Alertmanager, or Cloudflare Notifications can open incidents with plain alert emails:

```text
From: alerts@sentry.io
To: alerts@status.example.com
Subject: [CRITICAL] Redis connection pool exhausted [monitor:core-api]

Connection pool saturated at 100% in APAC region.
```

- **Severity inference**: Subjects containing `critical` / `p0` / `outage` → `critical`; `minor` / `warn` / `degraded` → `minor`; everything else → `major` (case-insensitive).
- **Monitor linking**: Include `[monitor:<slug>]` in the subject or body to link the incident to a specific monitor.

## Configuring an HMAC-SHA256 Signed Webhook Channel

Use `@openrin/plugin-notifications` to deliver signed webhooks (`x-rin-event` and `x-rin-signature: sha256=<hex>`) whenever incidents open or resolve:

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

## Admin Triage, REST API & MCP Tools

> [!NOTE]
> `incidents` registers a declarative `AdminResourceSpec` at `/admin/resources/incidents/events` (`site:manage` permission), delivering filtering, forms, and bulk actions with zero custom frontend code.

- **Search & filters**: Searches `title`, `summary`, and `monitor_slug`; filters by `status` (`investigating` / `identified` / `monitoring` / `resolved`) and `severity` (`critical` / `major` / `minor`).
- **Custom row & bulk actions**:
  - `acknowledge`: Advances selected `investigating` incidents to `identified`.
  - `resolve`: Marks selected incidents `resolved` after confirmation and emits `incident.resolved`.

### Public REST API

| Method & Route | Auth | Cache-Control | Response |
| :--- | :--- | :--- | :--- |
| `GET /api/v1/incidents` | Public read | `public, max-age=15, s-maxage=30, stale-while-revalidate=60` | Returns up to 50 recent incidents `{ items }` ordered by `started_at DESC, id DESC` (falls back to `{ items: [] }` on missing table) |
| `GET /api/v1/incidents/:id` | Public read | Default | Validates positive integer `id` (`400` if invalid, `404` if missing) and returns `{ incident, updates }` |

### MCP Tools

| Tool Name | Mutating | Permissions | Input Schema | Behavior |
| :--- | :--- | :--- | :--- | :--- |
| `list_incidents` | `false` | None | `{}` | Lists up to 50 recent incidents (`{ items }`) |
| `create_incident` | `true` | `site:manage` | `{ title: string, severity?: "critical"\|"major"\|"minor", summary?: string, monitorSlug?: string }` | Opens an incident with `source: "mcp"` and emits `incident.opened` |
| `resolve_incident` | `true` | `site:manage` | `{ id: integer, message?: string }` | Resolves an active incident and emits `incident.resolved`; returns `isError: true` if not active |

### Notification Events

| Event | Default Subject | Template Variables |
| :--- | :--- | :--- |
| `incident.opened` | `[{{siteName}}] Incident opened: {{title}}` | `siteName`, `title`, `content`, `severity`, `source`, `monitorSlug`, `status`, `timestamp` |
| `incident.resolved` | `[{{siteName}}] Incident resolved: {{title}}` | `siteName`, `title`, `content`, `severity`, `source`, `monitorSlug`, `status`, `timestamp` |

<details>
<summary>Developer Reference: Manifest, SQL Schema, Email Parser & Extensions</summary>

### Manifest & Capabilities (`plugins/incidents/rin.plugin.json`)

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

- **`inject.required`**: `["router", "db", "settings"]`
- **`inject.optional`**: `["email", "mcp", "resources", "notifier"]`
- **AOT dispatch**: `@openrin/cli` wires `incidents` into `API_EVENT_SUBSCRIBERS["monitor:status-changed"]` and `API_EMAIL_PLUGIN_IDS`.

### Inbound Email Parser Internals (`src/server/email-parser.ts`)

- Registered via `email.register("incidents:inbound-alert", ...)`.
- Reads at most **16 KiB** (`MAX_EMAIL_BYTES = 16 * 1024`) from `message.raw` via `readBoundedText` so oversized attachments cannot exhaust Worker memory.
- Truncates `subject` to 200 chars (fallback `"Inbound Alert"`) and the body snippet after `\r\n\r\n`/`\n\n` to 600 chars.
- Extracts lowercased `monitor_slug` matching `/\[monitor:([a-z0-9-]+)\]/i`.

### Declarative Form & Chunking

- **Form fields (`INCIDENT_FORM_FIELDS`)**: Primary `title` (required), `severity`, `status`, `summary`; Advanced `monitor_slug`, `source`, `reporter_email`.
- `acknowledge` updates rows in chunks of 80 (`chunkArray(ids, 80)`); `create`/`update` maintain `started_at`, `resolved_at`, and `cache.epoch`.

### Database Schema (`0001_init_incidents.sql`)

#### `status_incidents`

| Column | Type | Default / Constraint | Description |
| :--- | :--- | :--- | :--- |
| `id` | `INTEGER` | `PRIMARY KEY AUTOINCREMENT` | Primary key |
| `title` | `TEXT` | `NOT NULL` | Incident title |
| `severity` | `TEXT` | `'major' NOT NULL` | Severity level: `critical` \| `major` \| `minor` |
| `status` | `TEXT` | `'investigating' NOT NULL` | Lifecycle status: `investigating` \| `identified` \| `monitoring` \| `resolved` |
| `source` | `TEXT` | `'manual' NOT NULL` | Origin: `manual` \| `monitor` \| `email` \| `mcp` |
| `monitor_slug` | `TEXT` | `NULL` | Optional linked monitor `slug` |
| `summary` | `TEXT` | `'' NOT NULL` | Impact summary |
| `reporter_email` | `TEXT` | `NULL` | Sender email for inbound alerts or manual reporter |
| `started_at` | `TEXT` | ISO-8601 UTC | Incident start timestamp |
| `resolved_at` | `TEXT` | `NULL` | Resolution timestamp (`NULL` while active) |
| `created_at` / `updated_at` | `TEXT` | ISO-8601 UTC | Creation and update timestamps |

Indexes: `status_incidents_status_idx (status, started_at DESC)`, `status_incidents_monitor_idx (monitor_slug, status)`.

#### `status_incident_updates`

| Column | Type | Default / Constraint | Description |
| :--- | :--- | :--- | :--- |
| `id` | `INTEGER` | `PRIMARY KEY AUTOINCREMENT` | Primary key |
| `incident_id` | `INTEGER` | `NOT NULL REFERENCES status_incidents(id) ON DELETE CASCADE` | Foreign key to `status_incidents.id` |
| `status` | `TEXT` | `NOT NULL` | Incident status at the time of the update |
| `message` | `TEXT` | `NOT NULL` | Timeline entry message |
| `created_at` | `TEXT` | ISO-8601 UTC | Update timestamp |

Index: `status_incident_updates_inc_idx (incident_id, id ASC)`.

### Sample `samplePayload` Objects

`incident.opened`:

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

`incident.resolved`:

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

### Reacting to `incident:opened` in a Custom Plugin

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

</details>
