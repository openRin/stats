# 服务监控插件

`monitors` 插件（包名 `@openrin/plugin-monitors`，目录 `plugins/monitors`）是 OpenRin Stats 的核心探测引擎。它负责维护监控目标、通过 Cloudflare Cron + Queue 调度边缘 HTTP 可用性拨测、持久化探测历史、向其他插件广播状态变更事件，并在管理后台提供声明式 CRUD 资源与仪表盘概览卡片。

## 定位与架构

### 目录结构

```text
plugins/monitors/
├── rin.plugin.json                  # 插件清单（Manifest v2）与服务端能力声明
├── package.json
└── src/
    ├── migrations.ts                # D1 建表迁移（status_monitors, status_checks）
    ├── server.ts                    # 服务端插件入口：服务注册、Cron/Queue、通知事件与 MCP
    ├── admin.ts                     # Admin SPA 插件入口：注入仪表盘卡片插槽
    ├── admin/
    │   └── MonitorOverviewWidget.vue # 仪表盘监控概览组件（Vue 3）
    └── server/
        ├── probe.ts                 # HTTP 拨测执行器与状态判定逻辑
        ├── repository.ts            # D1 查询、唯一 slug 生成与公开列表聚合
        ├── resource-schema.ts       # 声明式管理后台表单字段定义（基础 + 高级分区）
        ├── resource.ts              # AdminResourceSpec 适配器与自定义动作（probe-now）
        └── routes-public.ts         # 公开只读路由（GET /v1/monitors）
```

### 拨测执行机制（`executeMonitorProbe`）

`src/server/probe.ts` 中的 `executeMonitorProbe(db, monitor, fetchImpl)` 封装了单次 HTTP 拨测流程：

1. **参数规范化**：`timeout_ms` 钳制在 `500`–`30000` 毫秒之间（默认 `5000`），请求方法转为大写（默认 `GET`），期望状态码默认 `200`。
2. **边缘请求**：使用 `fetchImpl` 发起请求，设置 `redirect: "follow"`、`signal: AbortSignal.timeout(timeoutMs)` 和请求头 `User-Agent: Rin-Edge-Status/1.0`，并在拿到状态码后立即取消响应体流（`res.body?.cancel()`）以避免无谓内存消耗。
3. **状态判定**：
   - `res.status === expected_status` 且耗时 `< timeoutMs * 0.7` → `operational`
   - `res.status === expected_status` 且耗时 `>= timeoutMs * 0.7` → `degraded`
   - 状态码不匹配 → `down`，`error = "Unexpected HTTP <actual> (expected <expected>)"`
   - 网络异常或超时 → `down`，`error` 记录异常消息
4. **原子写入与历史裁剪**：通过一次 `db.batch([...])` 原子执行三条语句——插入 `status_checks`、更新 `status_monitors` 的最新状态/延迟/错误/时间，并自动清理超出最近 **90 条**的历史探测记录。

### 跨插件服务与管理后台扩展

- **内核服务导出**：`server.ts` 通过模块扩展向 `@openrin/plugin-kernel` 的 `Services` 接口声明并注册了 `monitors` 服务：
  ```ts
  export interface MonitorsServiceApi {
    probeMonitor(idOrSlug: string | number): Promise<ProbeOutcome | null>;
  }
  ```
- **仪表盘卡片**：`src/admin.ts` 通过 `admin.addSlot("dashboard:widgets", { id: "monitors-overview", component: MonitorOverviewWidget, order: 5 })` 将 `MonitorOverviewWidget.vue` 注册到后台首页，拉取 `/api/v1/monitors` 展示正常/降级/中断数量与平均延迟，并提供直达 `/resources/monitors/targets` 的管理按钮。

## 清单与能力声明

`plugins/monitors/rin.plugin.json`：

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

服务端依赖注入声明：

- **`inject.required`**：`["router", "db", "settings"]`
- **`inject.optional`**：`["cron", "queue", "mcp", "resources", "notifier"]`
- **Cron 调度器（`monitors:schedule`）**：查询所有 `enabled = 1` 的监控目标；若存在 `queue` 服务则逐条投递 `{ type: "monitors:probe", data: { monitorId: monitor.id } }`，否则直接同步执行 `executeMonitorProbe`。
- **Queue 消费者（`monitors:probe`）**：按 `monitorId` 读取目标并校验 `enabled` 状态，执行 `executeMonitorProbe`，随后调用 `settingsSvc.bumpCacheEpoch()` 刷新边缘缓存并触发状态变更通知。

## 数据库 Schema 与迁移

迁移定义在 `src/migrations.ts`（`0001_init_monitors.sql`），插件拥有 `status_monitors` 与 `status_checks` 两张表。

### `status_monitors`

| 列名 | 类型 | 默认值 / 约束 | 说明 |
| :--- | :--- | :--- | :--- |
| `id` | `INTEGER` | `PRIMARY KEY AUTOINCREMENT` | 主键 ID |
| `slug` | `TEXT` | `NOT NULL UNIQUE` | 唯一标识（用于状态徽章 `/badge/:slug.svg` 与事件关联） |
| `name` | `TEXT` | `NOT NULL` | 显示名称 |
| `url` | `TEXT` | `NOT NULL` | 拨测目标 URL |
| `method` | `TEXT` | `'GET' NOT NULL` | HTTP 请求方法（表单支持 `GET` / `HEAD`） |
| `expected_status` | `INTEGER` | `200 NOT NULL` | 期望 HTTP 状态码 |
| `timeout_ms` | `INTEGER` | `5000 NOT NULL` | 单次探测超时（毫秒，执行期钳制为 `500`–`30000`） |
| `interval_sec` | `INTEGER` | `60 NOT NULL` | 目标期望间隔（秒，元数据字段） |
| `group_name` | `TEXT` | `'Core' NOT NULL` | 状态页分组名称 |
| `enabled` | `INTEGER` | `1 NOT NULL` | 是否启用定期探测（`1` 启用，`0` 暂停） |
| `status` | `TEXT` | `'unknown' NOT NULL` | 当前状态：`unknown` / `operational` / `degraded` / `down` |
| `last_latency_ms` | `INTEGER` | `NULL` | 最近一次探测耗时（毫秒） |
| `last_status_code` | `INTEGER` | `NULL` | 最近一次 HTTP 状态码 |
| `last_error` | `TEXT` | `NULL` | 最近一次失败原因 |
| `last_checked_at` | `TEXT` | `NULL` | 最近一次探测时间（ISO-8601 UTC） |
| `created_at` / `updated_at` | `TEXT` | ISO-8601 UTC | 创建与更新时间 |

索引：`status_monitors_enabled_idx (enabled, group_name, id)`。

### `status_checks`

| 列名 | 类型 | 默认值 / 约束 | 说明 |
| :--- | :--- | :--- | :--- |
| `id` | `INTEGER` | `PRIMARY KEY AUTOINCREMENT` | 主键 ID |
| `monitor_id` | `INTEGER` | `NOT NULL REFERENCES status_monitors(id) ON DELETE CASCADE` | 所属监控目标 ID |
| `status` | `TEXT` | `NOT NULL` | 本次探测结果状态 |
| `status_code` | `INTEGER` | `NULL` | 本次 HTTP 状态码 |
| `latency_ms` | `INTEGER` | `NOT NULL` | 本次耗时（毫秒） |
| `error` | `TEXT` | `NULL` | 错误详情 |
| `checked_at` | `TEXT` | ISO-8601 UTC | 探测时间戳 |

索引：`status_checks_monitor_time_idx (monitor_id, id DESC)`。每个监控目标在写入时自动保留最近 90 条记录。

## REST API、声明式资源、MCP 与通知事件

### 公开 REST API

| 方法与路径 | 鉴权 | 缓存策略 | 响应说明 |
| :--- | :--- | :--- | :--- |
| `GET /v1/monitors`（Worker 挂载为 `/api/v1/monitors`） | 公开只读 | `public, max-age=15, s-maxage=30, stale-while-revalidate=60` | 返回 `{ items }`，仅包含 `enabled = 1` 的目标（按 `group_name ASC, id ASC` 排序）。每项附加 `uptimePct`（基于最近最多 30 次探测计算，保留 1 位小数，无采样时为 `100`）与 `recentChecks`（按时间正序排列，最多 30 条，取自全局最近 600 条检查记录）。若尚未建表，安全降级返回 `{ items: [] }`。 |

### 声明式管理后台资源（`monitors/targets`）

通过 `resources.register("monitors", createMonitorResourceSpec(...))` 注册为 `AdminResourceSpec`，管理端接口挂载于 `/v1/admin/resources/monitors/targets`，需要 `site:manage` 权限（侧边栏图标 `activity`，排序 `navOrder: 10`）：

- **CRUD 行为**：
  - `list`：支持全文搜索（`name`、`slug`、`url`、`group_name`）、按 `status` 筛选与排序，并将 `enabled` 规范化为布尔值。
  - `create`：根据 `name` 自动调用 `generateUniqueMonitorSlug` 生成唯一 slug（若冲突则追加 `-2`…`-50` 或时间戳后缀），将 `enabled` 转为 `0/1` 写入，并调用 `bumpCacheEpoch()`。
  - `update`：允许更新 `name`、`url`、`group_name`、`method`、`expected_status`、`timeout_ms`、`interval_sec`、`enabled`（不修改既有 `slug` 以免破坏外部状态徽章链接），成功后刷新 `cache.epoch`。
  - `remove`：删除目标（级联删除关联 `status_checks`）并刷新 `cache.epoch`。
- **表单分区（`MONITOR_FORM_FIELDS`）**：
  - 基础字段：`name`（必填）、`url`（必填）、`enabled`（默认 `true`）。
  - 高级折叠区（`section: "advanced"`）：`group_name`（默认 `"Core"`）、`method`（`GET` / `HEAD`）、`expected_status`（默认 `200`）、`timeout_ms`（默认 `5000`）、`interval_sec`（默认 `60`）。
- **自定义行/批量动作**：
  - `probe-now`（`scope: "both"`，标签 `Probe Now`）：对所选监控目标逐一调用 `probeByIdOrSlug(id)` 立即执行拨测，返回 `{ updated }`。

### MCP 工具

| 工具名 | 是否写入 | 权限要求 | 输入参数 | 返回值 |
| :--- | :--- | :--- | :--- | :--- |
| `list_monitors` | 否 | 无额外权限 | `{}` | `{ items }`（与公开列表一致的最新状态与延迟） |
| `probe_monitor` | 是 | `site:manage` | `{ target: string }`（必填，数字 ID 或 slug） | `ProbeOutcome`；目标不存在时返回 `isError: true` |

### 内部事件与通知事件

当 `outcome.changed === true` 时，`emitStatusChange` 会依次执行：

1. **EventBus 内部事件**：`ctx.emit.parallel("monitor:status-changed", outcome)`，事件载荷为 `ProbeOutcome`（`monitorId`, `slug`, `name`, `previousStatus`, `currentStatus`, `changed`, `statusCode`, `latencyMs`, `error`, `checkedAt`）。
2. **统一通知事件**（通过 `notifier.registerEvent` 注册并由 `notifier.notify` 投递）：

#### `monitor.down`

- **触发条件**：`outcome.changed && outcome.currentStatus === "down"`
- **可用模板变量**：`siteName`, `title`, `content`, `url`, `monitorSlug`, `statusCode`, `latencyMs`（及通知引擎内置 `timestamp`）
- **默认模板（`defaultTemplate`）**：
  - `subject`：`[{{siteName}}] Monitor down: {{title}}`
  - `body`：
    ```text
    Monitor: {{title}}
    Details: {{content}}
    URL: {{url}}
    Time: {{timestamp}}
    ```
- **示例载荷（`samplePayload`）**：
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

- **触发条件**：`outcome.changed && outcome.previousStatus === "down" && outcome.currentStatus === "operational"`
- **可用模板变量**：`siteName`, `title`, `content`, `url`, `monitorSlug`, `statusCode`, `latencyMs`（及 `timestamp`）
- **默认模板（`defaultTemplate`）**：
  - `subject`：`[{{siteName}}] Monitor recovered: {{title}}`
  - `body`：
    ```text
    Monitor: {{title}} is back online.
    Details: {{content}}
    URL: {{url}}
    Time: {{timestamp}}
    ```
- **示例载荷（`samplePayload`）**：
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

## 扩展与定制示例

### 1. 在其他插件中触发即时拨测

由于 `monitors` 向内核提供了类型化的 `monitors` 服务，任意服务端插件均可在注入后按 ID 或 slug 主动探测：

```ts
import { defineServerPlugin } from "@openrin/plugin-kernel/server";

export default defineServerPlugin({
  id: "deploy-verifier",
  name: "Deploy Verifier",
  description: "Trigger an immediate probe after a deployment webhook",
  inject: { required: ["router"], optional: ["monitors"] },
  apply(ctx) {
    const monitors = ctx.service("monitors");
    // 在路由或队列任务中调用：
    // const outcome = await monitors?.probeMonitor("core-api");
  },
});
```

### 2. 订阅 `monitor:status-changed` 实现自定义联动

在自定义插件的 `rin.plugin.json` 中声明 `"serverCapabilities": { "events": ["monitor:status-changed"] }`（以便 `@openrin/cli` 生成 AOT 订阅映射），然后在 `server.ts` 中监听：

```ts
import { defineServerPlugin } from "@openrin/plugin-kernel/server";

export default defineServerPlugin({
  id: "sla-reporter",
  name: "SLA Reporter",
  description: "Record monitor transitions for external telemetry",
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

### 3. 通过 API 批量创建监控目标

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
