# 服务监控插件

`monitors` 插件（`@openrin/plugin-monitors`）是 OpenRin Stats 的核心探测引擎。它通过 Cloudflare Cron + Queue 定期对 HTTP(S) 服务执行边缘可用性拨测，记录最近 **90 次**探测历史，提供管理后台仪表盘概览卡片，并在状态变化时触发告警通知与自动故障单联动。

## 状态判定规则

每次拨测会在 `500`–`30000` 毫秒的超时范围内（默认 `5000ms`）发起请求（`User-Agent: Rin-Edge-Status/1.0`，`redirect: "manual"` 手动跟随重定向且最多 3 跳，逐跳校验目标地址，并在收到响应头后立即释放响应体）：

| 状态 | 判定条件 |
| :--- | :--- |
| `operational` | 响应状态码等于期望值，且耗时 `< timeout_ms * 0.7` |
| `degraded` | 响应状态码等于期望值，且耗时 `>= timeout_ms * 0.7` |
| `down` | 状态码不匹配（记录 `Unexpected HTTP <actual> (expected <expected>)`）、网络异常或超时 |
| `unknown` | 尚未执行过任何探测的新建目标 |

## 在管理后台管理监控目标

安装运行后，管理后台提供两处入口：

- **仪表盘概览卡片**：在后台首页自动展示正常 / 降级 / 中断数量与平均延迟，并附带直达监控列表的快捷入口。
- **监控目标列表**（`/admin/resources/monitors/targets`，需 `site:manage` 权限）：支持搜索（名称、`slug`、URL、分组）、按状态筛选与排序。

### 表单字段说明

| 分区 | 字段 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| 基础 | `name`（必填） | — | 显示名称；创建时自动生成唯一 `slug`（更新时锁定以保护徽章链接） |
| 基础 | `url`（必填） | — | 目标 HTTP(S) URL |
| 基础 | `enabled` | `true` | 是否启用定期探测 |
| 高级 | `group_name` | `"Core"` | 公开状态页上的分组标题 |
| 高级 | `method` | `"GET"` | 请求方法（`GET` / `HEAD`） |
| 高级 | `expected_status` | `200` | 期望 HTTP 状态码 |
| 高级 | `timeout_ms` | `5000` | 单次探测超时（毫秒，运行时钳制在 `500`–`30000`） |
| 高级 | `interval_sec` | `60` | 期望检查间隔（元数据字段，实际频率由 Worker Cron 控制） |

### 即时拨测与批量创建

- **即时拨测**：选中单个或多个监控目标，执行 **Probe Now** 动作即可立即触发拨测并刷新状态与缓存。
- **通过 API 批量创建**：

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

## API、MCP 工具与通知事件

### 公开与管理端 REST API

| 方法与路径 | 鉴权 | 缓存策略 | 说明 |
| :--- | :--- | :--- | :--- |
| `GET /api/v1/monitors` | 公开只读 | `public, max-age=15, s-maxage=30, stale-while-revalidate=60` | 返回启用目标 `{ items }`（含 `uptimePct` 与最近最多 30 条 `recentChecks`；缺表时降级返回 `{ items: [] }`） |
| `/api/v1/admin/resources/monitors/targets` | `site:manage` | 不缓存 | 声明式 CRUD 与 `probe-now` 自定义动作 |

### MCP 工具

| 工具名 | 是否写入 | 权限要求 | 输入参数 | 返回值 |
| :--- | :--- | :--- | :--- | :--- |
| `list_monitors` | 否 | 无额外权限 | `{}` | `{ items }`（与公开列表一致的最新状态与延迟） |
| `probe_monitor` | 是 | `site:manage` | `{ target: string }`（数字 ID 或 `slug`） | `ProbeOutcome`；目标不存在时返回 `isError: true` |

### 通知事件

当监控目标状态发生变化时，插件会广播内部事件 `monitor:status-changed`，并向统一通知中心投递以下事件：

| 事件名 | 触发条件 | 默认邮件/消息主题 |
| :--- | :--- | :--- |
| `monitor.down` | 状态变更且新状态为 `down` | `[{{siteName}}] Monitor down: {{title}}` |
| `monitor.recovered` | 从 `down` 恢复至 `operational` | `[{{siteName}}] Monitor recovered: {{title}}` |

可用模板变量：`siteName`、`title`、`content`、`url`、`monitorSlug`、`statusCode`、`latencyMs` 与内置 `timestamp`。

<details>
<summary>开发者参考：清单、数据库 Schema、DI 服务与扩展示例</summary>

### 清单与能力声明（`plugins/monitors/rin.plugin.json`）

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

- **`inject.required`**：`["router", "db", "settings"]`
- **`inject.optional`**：`["cron", "queue", "mcp", "resources", "notifier"]`
- **Cron（`monitors:schedule`）**：查询所有 `enabled = 1` 目标；有 `queue` 服务时逐条投递 `{ type: "monitors:probe", data: { monitorId } }`，否则同步执行 `executeMonitorProbe`。
- **Queue（`monitors:probe`）**：校验目标存在且启用，执行探测并调用 `settingsSvc.bumpCacheEpoch()`，随后触发状态变更事件。
- **仪表盘插槽**：`src/admin.ts` 向 `dashboard:widgets` 注册 `MonitorOverviewWidget.vue`（`id: "monitors-overview"`，`order: 5`）。

### 原子写入与历史裁剪

`executeMonitorProbe(db, monitor, fetchImpl)` 通过一次 `db.batch([...])` 原子执行三条语句：插入 `status_checks`、更新 `status_monitors` 最新状态/延迟/错误/时间，并自动清理超出最近 **90 条**的历史记录。

### 数据库 Schema（`0001_init_monitors.sql`）

#### `status_monitors`

| 列名 | 类型 | 默认值 / 约束 | 说明 |
| :--- | :--- | :--- | :--- |
| `id` | `INTEGER` | `PRIMARY KEY AUTOINCREMENT` | 主键 ID |
| `slug` | `TEXT` | `NOT NULL UNIQUE` | 唯一标识（用于 `/badge/:slug.svg` 与事件关联） |
| `name` | `TEXT` | `NOT NULL` | 显示名称 |
| `url` | `TEXT` | `NOT NULL` | 拨测目标 URL |
| `method` | `TEXT` | `'GET' NOT NULL` | HTTP 请求方法（`GET` / `HEAD`） |
| `expected_status` | `INTEGER` | `200 NOT NULL` | 期望 HTTP 状态码 |
| `timeout_ms` | `INTEGER` | `5000 NOT NULL` | 单次探测超时（毫秒，钳制为 `500`–`30000`） |
| `interval_sec` | `INTEGER` | `60 NOT NULL` | 目标期望间隔（秒，元数据字段） |
| `group_name` | `TEXT` | `'Core' NOT NULL` | 状态页分组名称 |
| `enabled` | `INTEGER` | `1 NOT NULL` | 是否启用定期探测（`1` / `0`） |
| `status` | `TEXT` | `'unknown' NOT NULL` | 当前状态：`unknown` / `operational` / `degraded` / `down` |
| `last_latency_ms` | `INTEGER` | `NULL` | 最近一次探测耗时（毫秒） |
| `last_status_code` | `INTEGER` | `NULL` | 最近一次 HTTP 状态码 |
| `last_error` | `TEXT` | `NULL` | 最近一次失败原因 |
| `last_checked_at` | `TEXT` | `NULL` | 最近一次探测时间（ISO-8601 UTC） |
| `created_at` / `updated_at` | `TEXT` | ISO-8601 UTC | 创建与更新时间 |

索引：`status_monitors_enabled_idx (enabled, group_name, id)`。

#### `status_checks`

| 列名 | 类型 | 默认值 / 约束 | 说明 |
| :--- | :--- | :--- | :--- |
| `id` | `INTEGER` | `PRIMARY KEY AUTOINCREMENT` | 主键 ID |
| `monitor_id` | `INTEGER` | `NOT NULL REFERENCES status_monitors(id) ON DELETE CASCADE` | 所属监控目标 ID |
| `status` | `TEXT` | `NOT NULL` | 本次探测结果状态 |
| `status_code` | `INTEGER` | `NULL` | 本次 HTTP 状态码 |
| `latency_ms` | `INTEGER` | `NOT NULL` | 本次耗时（毫秒） |
| `error` | `TEXT` | `NULL` | 错误详情 |
| `checked_at` | `TEXT` | ISO-8601 UTC | 探测时间戳 |

索引：`status_checks_monitor_time_idx (monitor_id, id DESC)`。

### 内核服务与通知示例载荷

`server.ts` 注册了类型化的 `monitors` 服务，可供其他插件按 ID 或 `slug` 主动探测：

```ts
export interface MonitorsServiceApi {
  probeMonitor(idOrSlug: string | number): Promise<ProbeOutcome | null>;
}
```

#### 通知示例载荷（`samplePayload`）

`monitor.down`：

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

`monitor.recovered`：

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

### 在其他插件中调用拨测或订阅事件

```ts
import { defineServerPlugin } from "@openrin/plugin-kernel/server";

export default defineServerPlugin({
  id: "deploy-verifier",
  name: "Deploy Verifier",
  description: "Trigger an immediate probe after a deployment webhook",
  inject: { required: ["router"], optional: ["monitors"] },
  apply(ctx) {
    const monitors = ctx.service("monitors");
    // const outcome = await monitors?.probeMonitor("core-api");
  },
});
```

订阅 `monitor:status-changed` 时，需先在 `rin.plugin.json` 中声明 `"serverCapabilities": { "events": ["monitor:status-changed"] }`：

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

</details>
