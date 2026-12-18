# 故障事件插件

`incidents` 插件（包名 `@openrin/plugin-incidents`，目录 `plugins/incidents`）为 OpenRin Stats 提供完整的故障事件生命周期管理。它能够同时承接来自 `monitors` 拨测事件的自动建单与自动恢复、来自 Cloudflare Email Routing 的入站告警邮件建单，以及来自管理后台或 MCP 工具的人工处置流程。

## 定位与架构

### 目录结构

```text
plugins/incidents/
├── rin-plugin.json               # 插件清单（Manifest v2），声明路由、事件订阅与服务能力
├── package.json
└── src/
    ├── migrations.ts             # D1 迁移（status_incidents, status_incident_updates）
    ├── server.ts                 # 服务端插件入口：事件监听、入站邮件、通知注册与资源挂载
    └── server/
        ├── email-parser.ts       # 流式有界（16 KiB）告警邮件解析、级别推断与监控标签提取
        ├── mcp-tools.ts          # MCP 工具（list_incidents, create_incident, resolve_incident）
        ├── repository.ts         # D1 写入原语（openIncident, resolveIncidentById）与列白名单
        ├── resource-schema.ts    # 声明式管理后台表单字段定义
        ├── resource.ts           # AdminResourceSpec 适配器与 acknowledge/resolve 处置动作
        └── routes-public.ts      # 公开只读路由（GET /v1/incidents, GET /v1/incidents/:id）
```

> **零自定义前端代码的管理界面**：`incidents` 不需要 `src/admin.ts` 或 Vue 组件——它通过 `resources.register("incidents", ...)` 完整声明表格列、徽章色调、筛选器、表单分区与批量确认/恢复动作，由 `@openrin/admin-app` 自动渲染出支持多语言的故障事件管理台。

### 自动化故障流转机制

1. **拨测事件联动（`monitor:status-changed`）**：
   - 当 `ev.currentStatus === "down"` 时：先查询 `status_incidents` 中是否存在同一 `monitor_slug` 且 `status != 'resolved'` 的进行中事件，避免重复建单；若不存在，调用 `openIncident` 创建一条 `severity: "critical"`、`source: "monitor"`、标题为 `${ev.name} is down` 的故障单，并写入首条 `investigating` 时间线记录（`Automated alert: <summary>`），随后刷新 `cache.epoch` 并广播 `incident:opened` / `incident.opened`。
   - 当 `ev.currentStatus === "operational"` 时：仅查找 `monitor_slug = ev.slug AND source = 'monitor' AND status != 'resolved'` 的自动事件（**不会误关闭**人工或邮件创建的事件），调用 `resolveIncidentById` 标记为 `resolved`，追加时间线记录 `Monitor <name> recovered (<latencyMs> ms).`，刷新 `cache.epoch` 并广播 `incident:resolved` / `incident.resolved`。

2. **入站告警邮件解析（`src/server/email-parser.ts`）**：
   - 通过 `email.register("incidents:inbound-alert", ...)` 接入 Cloudflare Email Routing。
   - 使用 `readBoundedText` 最多只读取前 **16 KiB**（`MAX_EMAIL_BYTES = 16 * 1024`）邮件流，防止大附件耗尽 Worker 内存。
   - **标题与发件人**：提取 `subject` 请求头（最长 200 字符，缺省 `"Inbound Alert"`）与 `from`（缺省 `"unknown@localhost"`）。
   - **正文摘要**：按 `\r\n\r\n` 或 `\n\n` 分离邮件头与正文，规范化换行并截断至 600 字符。
   - **严重级别推断（`inferSeverity(subject)`）**：
     - 标题包含 `critical`、`p0` 或 `outage`（忽略大小写）→ `critical`
     - 标题包含 `minor`、`warn` 或 `degraded`（忽略大小写）→ `minor`
     - 其他情况 → `major`
   - **关联监控目标**：在 `${subject}\n${summary}` 中匹配正则 `/\[monitor:([a-z0-9-]+)\]/i`，提取小写 slug 写入 `monitor_slug`。

## 清单与能力声明

`plugins/incidents/rin-plugin.json`：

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

服务端依赖注入声明：

- **`inject.required`**：`["router", "db", "settings"]`
- **`inject.optional`**：`["email", "mcp", "resources", "notifier"]`
- **AOT 路由与触发分发**：`@openrin/cli` 根据清单将 `incidents` 注册到 `API_EVENT_SUBSCRIBERS["monitor:status-changed"]` 与 `API_EMAIL_PLUGIN_IDS`，确保即使在高并发边缘场景下也仅按需加载对应插件。

## 数据库 Schema 与迁移

迁移定义在 `src/migrations.ts`（`0001_init_incidents.sql`），插件拥有 `status_incidents` 与 `status_incident_updates` 两张表。

### `status_incidents`

| 列名 | 类型 | 默认值 / 约束 | 说明 |
| :--- | :--- | :--- | :--- |
| `id` | `INTEGER` | `PRIMARY KEY AUTOINCREMENT` | 故障单主键 ID |
| `title` | `TEXT` | `NOT NULL` | 故障标题 |
| `severity` | `TEXT` | `'major' NOT NULL` | 严重程度：`critical` / `major` / `minor` |
| `status` | `TEXT` | `'investigating' NOT NULL` | 流转状态：`investigating` / `identified` / `monitoring` / `resolved` |
| `source` | `TEXT` | `'manual' NOT NULL` | 触发来源：`manual` / `monitor` / `email` / `mcp` |
| `monitor_slug` | `TEXT` | `NULL` | 关联的监控目标 slug |
| `summary` | `TEXT` | `'' NOT NULL` | 故障影响范围与概要说明 |
| `reporter_email` | `TEXT` | `NULL` | 告警邮件发件人或报告人邮箱 |
| `started_at` | `TEXT` | ISO-8601 UTC | 故障开始时间 |
| `resolved_at` | `TEXT` | `NULL` | 故障恢复时间（未恢复为 `NULL`） |
| `created_at` / `updated_at` | `TEXT` | ISO-8601 UTC | 创建与更新时间 |

索引：`status_incidents_status_idx (status, started_at DESC)`、`status_incidents_monitor_idx (monitor_slug, status)`。

### `status_incident_updates`

| 列名 | 类型 | 默认值 / 约束 | 说明 |
| :--- | :--- | :--- | :--- |
| `id` | `INTEGER` | `PRIMARY KEY AUTOINCREMENT` | 时间线节点主键 ID |
| `incident_id` | `INTEGER` | `NOT NULL REFERENCES status_incidents(id) ON DELETE CASCADE` | 所属故障单 ID |
| `status` | `TEXT` | `NOT NULL` | 该更新节点对应的状态 |
| `message` | `TEXT` | `NOT NULL` | 进展说明文本 |
| `created_at` | `TEXT` | ISO-8601 UTC | 记录时间（ISO-8601 UTC） |

索引：`status_incident_updates_inc_idx (incident_id, id ASC)`。

## REST API、声明式资源、MCP 与通知事件

### 公开 REST API

| 方法与路径 | 鉴权 | 缓存策略 | 响应说明 |
| :--- | :--- | :--- | :--- |
| `GET /v1/incidents`（Worker 挂载为 `/api/v1/incidents`） | 公开只读 | `public, max-age=15, s-maxage=30, stale-while-revalidate=60` | 返回 `{ items }`，最多 50 条记录，按 `started_at DESC, id DESC` 排序；缺表时降级返回 `{ items: [] }`。 |
| `GET /v1/incidents/:id` | 公开只读 | 默认 | 校验正整数 `id`（非法返回 `400 BAD_REQUEST`，不存在返回 `404 NOT_FOUND`），返回 `{ incident, updates }`，其中 `updates` 按 `id ASC` 正序返回。 |

### 声明式管理后台资源（`incidents/events`）

通过 `resources.register("incidents", createIncidentResourceSpec(...))` 注册，管理端接口为 `/v1/admin/resources/incidents/events`，需要 `site:manage` 权限（侧边栏图标 `alert-triangle`，排序 `navOrder: 20`）：

- **搜索与筛选**：支持按 `title`、`summary`、`monitor_slug` 搜索；支持按 `status`（4 种状态）与 `severity`（3 种级别）筛选。
- **创建与更新副作用**：
  - `create`：默认 `source = "manual"`、空 `summary` 回退为 `title`，自动写入 `started_at`（若初始状态即为 `resolved` 则同时写入 `resolved_at`），刷新 `cache.epoch`，并按状态触发 `incident.resolved` 或 `incident.opened`。
  - `update`：当状态更新为 `resolved` 时写入 `resolved_at` 并触发 `incident.resolved`；切回未恢复状态时自动清空 `resolved_at`。
- **表单分区（`INCIDENT_FORM_FIELDS`）**：
  - 基础字段：`title`（必填）、`severity`、`status`、`summary`（textarea）。
  - 高级折叠区（`section: "advanced"`）：`monitor_slug`、`source`、`reporter_email`。
- **自定义行/批量动作**：
  - `acknowledge`（`scope: "both"`）：使用 `chunkArray(ids, 80)` 分片将处于 `investigating` 的所选故障批量推进为 `identified`。
  - `resolve`（`scope: "both"`，带确认弹窗 `"Mark the selected incident(s) as resolved?"`）：逐条调用 `resolveIncidentById` 写入时间线消息 `"Marked resolved from admin console."` 并触发 `incident:resolved` / `incident.resolved`。

### MCP 工具

定义于 `src/server/mcp-tools.ts`：

| 工具名 | 是否写入 | 权限要求 | 输入参数 | 行为与返回值 |
| :--- | :--- | :--- | :--- | :--- |
| `list_incidents` | 否 | 无额外权限 | `{}` | 返回最近 50 条故障记录 `{ items }` |
| `create_incident` | 是 | `site:manage` | `{ title: string, severity?: "critical"\|"major"\|"minor", summary?: string, monitorSlug?: string }`（`title` 必填） | 以 `source: "mcp"` 创建故障单并追加 `"Opened via MCP tool."`，刷新缓存并触发 `incident.opened` |
| `resolve_incident` | 是 | `site:manage` | `{ id: integer, message?: string }`（`id` 必填） | 解决指定进行中故障（默认消息 `"Resolved via MCP tool."`），刷新缓存并触发 `incident.resolved`；未找到活跃故障时返回 `isError: true` |

### 内部事件与通知事件

每次故障创建或恢复时，`incidents` 会并行广播内部 EventBus 事件（`incident:opened` / `incident:resolved`，载荷为 `IncidentRow`），并向 `notifier` 投递对应通知事件：

#### `incident.opened`

- **可用模板变量**：`siteName`, `title`, `content`, `severity`, `source`, `monitorSlug`, `status`（及 `timestamp`）
- **默认模板（`defaultTemplate`）**：
  - `subject`：`[{{siteName}}] Incident opened: {{title}}`
  - `body`：
    ```text
    Incident: {{title}}
    Summary: {{content}}
    Status: {{status}}
    Time: {{timestamp}}
    ```
- **示例载荷（`samplePayload`）**：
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

- **可用模板变量**：`siteName`, `title`, `content`, `severity`, `source`, `monitorSlug`, `status`（及 `timestamp`）
- **默认模板（`defaultTemplate`）**：
  - `subject`：`[{{siteName}}] Incident resolved: {{title}}`
  - `body`：
    ```text
    Incident resolved: {{title}}
    Summary: {{content}}
    Time: {{timestamp}}
    ```
- **示例载荷（`samplePayload`）**：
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

## 扩展与定制示例

### 1. 接入第三方告警邮件（Cloudflare Email Routing）

在 Cloudflare Email Routing 中将告警收件地址（如 `alerts@status.example.com`）路由至 `rin-stats` Worker。外部监控平台（Sentry、Alertmanager、Cloudflare Notifications 等）只需在邮件主题或正文里携带级别关键字与 `[monitor:<slug>]` 标签，即可自动关联对应监控服务：

```text
From: alerts@sentry.io
To: alerts@status.example.com
Subject: [CRITICAL] Redis connection pool exhausted [monitor:core-api]

Connection pool saturated at 100% in APAC region.
```

上述邮件会被解析为 `severity: "critical"`、`source: "email"`、`monitor_slug: "core-api"`，并自动出现在状态页与通知渠道中。

### 2. 配置 HMAC-SHA256 签名告警 Webhook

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

### 3. 监听 `incident:opened` 同步到外部工单系统

在自定义服务端插件清单中声明 `"events": ["incident:opened", "incident:resolved"]`，随后在 `apply(ctx)` 中订阅：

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
