# 故障事件插件

`incidents` 插件（`@openrin/plugin-incidents`）为 OpenRin Stats 提供完整的故障事件生命周期管理：自动承接 `monitors` 拨测事件开单与恢复、解析来自 Cloudflare Email Routing 的外部告警邮件，并支持通过管理后台或 MCP 工具进行人工处置。

## 自动开单与自动恢复规则

订阅 `monitors` 插件广播的 `monitor:status-changed` 事件后：

- **自动开单**（`currentStatus === "down"`）：若同一 `monitor_slug` 当前没有未解决的故障单，自动创建一条 `severity: "critical"`、`source: "monitor"`、标题为 `${ev.name} is down` 的故障单，并写入首条 `investigating` 时间线记录，随后刷新边缘缓存并发送 `incident.opened` 通知。
- **自动恢复**（`currentStatus === "operational"`）：仅查找 `source = 'monitor'` 且未解决的关联故障单（**不会误关闭**人工或邮件创建的事件），自动标记为 `resolved`、追加恢复时间线并发送 `incident.resolved` 通知。

## 接入外部告警邮件（Cloudflare Email Routing）

在 Cloudflare Email Routing 中将告警收件地址（例如 `alerts@status.example.com`）路由至 `rin-stats` Worker。Sentry、Alertmanager、Cloudflare Notifications 等外部监控工具只需发送普通告警邮件即可自动建单：

```text
From: alerts@sentry.io
To: alerts@status.example.com
Subject: [CRITICAL] Redis connection pool exhausted [monitor:core-api]

Connection pool saturated at 100% in APAC region.
```

- **严重级别自动推断**：主题包含 `critical` / `p0` / `outage` → `critical`；包含 `minor` / `warn` / `degraded` → `minor`；其余 → `major`（忽略大小写）。
- **关联监控目标**：在主题或正文中携带 `[monitor:<slug>]` 标签，即可自动关联到对应监控服务。

## 配置 HMAC-SHA256 签名 Webhook 告警渠道

结合 `@openrin/plugin-notifications`，可通过管理接口订阅故障事件并自动携带 `x-rin-event` 与 `x-rin-signature: sha256=<hex>` 签名头：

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

## 管理后台处置、API 与 MCP 工具

> [!NOTE]
> `incidents` 通过声明式 `AdminResourceSpec` 挂载于 `/admin/resources/incidents/events`（需 `site:manage` 权限），零自定义前端代码即可获得完整筛选、表单与批量处置界面。

- **搜索与筛选**：支持按 `title`、`summary`、`monitor_slug` 搜索，按 `status`（`investigating` / `identified` / `monitoring` / `resolved`）与 `severity`（`critical` / `major` / `minor`）筛选。
- **自定义行/批量动作**：
  - `acknowledge`：将所选 `investigating` 故障批量推进为 `identified`。
  - `resolve`：确认后标记为 `resolved` 并触发 `incident.resolved` 通知。

### 公开 REST API

| 方法与路径 | 鉴权 | 缓存策略 | 响应说明 |
| :--- | :--- | :--- | :--- |
| `GET /api/v1/incidents` | 公开只读 | `public, max-age=15, s-maxage=30, stale-while-revalidate=60` | 返回最近 50 条故障 `{ items }`（按 `started_at DESC, id DESC` 排序；缺表时降级返回 `{ items: [] }`） |
| `GET /api/v1/incidents/:id` | 公开只读 | 默认 | 校验正整数 `id`（非法 `400`，不存在 `404`），返回 `{ incident, updates }` 时间线 |

### MCP 工具

| 工具名 | 是否写入 | 权限要求 | 输入参数 | 行为与返回值 |
| :--- | :--- | :--- | :--- | :--- |
| `list_incidents` | 否 | 无额外权限 | `{}` | 返回最近 50 条故障记录 `{ items }` |
| `create_incident` | 是 | `site:manage` | `{ title: string, severity?: "critical"\|"major"\|"minor", summary?: string, monitorSlug?: string }` | 以 `source: "mcp"` 创建故障单并触发 `incident.opened` |
| `resolve_incident` | 是 | `site:manage` | `{ id: integer, message?: string }` | 解决指定活跃故障并触发 `incident.resolved`；未找到返回 `isError: true` |

### 通知事件

| 事件名 | 默认主题 | 可用模板变量 |
| :--- | :--- | :--- |
| `incident.opened` | `[{{siteName}}] Incident opened: {{title}}` | `siteName`, `title`, `content`, `severity`, `source`, `monitorSlug`, `status`, `timestamp` |
| `incident.resolved` | `[{{siteName}}] Incident resolved: {{title}}` | `siteName`, `title`, `content`, `severity`, `source`, `monitorSlug`, `status`, `timestamp` |

<details>
<summary>开发者参考：清单、数据库 Schema、邮件解析细节与扩展示例</summary>

### 清单与能力声明（`plugins/incidents/rin.plugin.json`）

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

- **`inject.required`**：`["router", "db", "settings"]`
- **`inject.optional`**：`["email", "mcp", "resources", "notifier"]`
- **AOT 分发**：`@openrin/cli` 将 `incidents` 注册至 `API_EVENT_SUBSCRIBERS["monitor:status-changed"]` 与 `API_EMAIL_PLUGIN_IDS`。

### 入站告警邮件解析实现（`src/server/email-parser.ts`）

- 通过 `email.register("incidents:inbound-alert", ...)` 接入 Cloudflare Email Routing。
- 使用 `readBoundedText` 最多只读取前 **16 KiB**（`MAX_EMAIL_BYTES = 16 * 1024`）邮件流，防止大附件耗尽 Worker 内存。
- `subject` 截断至 200 字符（缺省 `"Inbound Alert"`），正文摘要按空行分离头部后截断至 600 字符。
- 使用正则 `/\[monitor:([a-z0-9-]+)\]/i` 提取小写 `monitor_slug`。

### 声明式表单与批量分片

- **表单分区（`INCIDENT_FORM_FIELDS`）**：基础字段 `title`（必填）、`severity`、`status`、`summary`；高级折叠区 `monitor_slug`、`source`、`reporter_email`。
- `acknowledge` 动作按 `chunkArray(ids, 80)` 分片更新；`create`/`update` 副作用自动维护 `started_at`、`resolved_at` 与 `cache.epoch`。

### 数据库 Schema（`0001_init_incidents.sql`）

#### `status_incidents`

| 列名 | 类型 | 默认值 / 约束 | 说明 |
| :--- | :--- | :--- | :--- |
| `id` | `INTEGER` | `PRIMARY KEY AUTOINCREMENT` | 故障单主键 ID |
| `title` | `TEXT` | `NOT NULL` | 故障标题 |
| `severity` | `TEXT` | `'major' NOT NULL` | 严重程度：`critical` / `major` / `minor` |
| `status` | `TEXT` | `'investigating' NOT NULL` | 流转状态：`investigating` / `identified` / `monitoring` / `resolved` |
| `source` | `TEXT` | `'manual' NOT NULL` | 触发来源：`manual` / `monitor` / `email` / `mcp` |
| `monitor_slug` | `TEXT` | `NULL` | 关联的监控目标 `slug` |
| `summary` | `TEXT` | `'' NOT NULL` | 故障影响范围与概要说明 |
| `reporter_email` | `TEXT` | `NULL` | 告警邮件发件人或报告人邮箱 |
| `started_at` | `TEXT` | ISO-8601 UTC | 故障开始时间 |
| `resolved_at` | `TEXT` | `NULL` | 故障恢复时间（未恢复为 `NULL`） |
| `created_at` / `updated_at` | `TEXT` | ISO-8601 UTC | 创建与更新时间 |

索引：`status_incidents_status_idx (status, started_at DESC)`、`status_incidents_monitor_idx (monitor_slug, status)`。

#### `status_incident_updates`

| 列名 | 类型 | 默认值 / 约束 | 说明 |
| :--- | :--- | :--- | :--- |
| `id` | `INTEGER` | `PRIMARY KEY AUTOINCREMENT` | 时间线节点主键 ID |
| `incident_id` | `INTEGER` | `NOT NULL REFERENCES status_incidents(id) ON DELETE CASCADE` | 所属故障单 ID |
| `status` | `TEXT` | `NOT NULL` | 该更新节点对应的状态 |
| `message` | `TEXT` | `NOT NULL` | 进展说明文本 |
| `created_at` | `TEXT` | ISO-8601 UTC | 记录时间（ISO-8601 UTC） |

索引：`status_incident_updates_inc_idx (incident_id, id ASC)`。

### 通知示例载荷（`samplePayload`）

`incident.opened`：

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

`incident.resolved`：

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

### 监听 `incident:opened` 同步到外部工单系统

在自定义插件清单中声明 `"events": ["incident:opened", "incident:resolved"]`，随后在 `apply(ctx)` 中订阅：

```ts
import { defineServerPlugin } from "@openrin/plugin-kernel/server";

export default defineServerPlugin({
  id: "issue-sync",
  name: "Issue Tracker Sync",
  description: "Mirror critical incidents to an external issue tracker",
  apply(ctx) {
    ctx.on("incident:opened", async (raw) => {
      const incident = raw as { id: number; title: string; severity: string; summary: string };
      if (incident.severity !== "critical") return;
      // 在此处入队异步同步任务（避免使用 waitUntil）
    });
  },
});
```

</details>
