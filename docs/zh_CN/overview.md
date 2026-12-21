# OpenRin Stats 总览

`openRin/stats`（Edge Status & Alert Desk）是一个基于 Cloudflare Workers、D1 与 Queue 构建的开源边缘服务监控、故障事件台与公开状态页系统。它提供 **30 格可用性条形图、自动开单/恢复的故障时间线、HMAC-SHA256 Webhook 与邮件告警，以及可嵌入 README 的动态 SVG 状态徽章**。

> [!NOTE]
> `openRin/stats` 与博客系统 `openRin/Rin` 共享同一套 [`@openrin/*` SDK](https://github.com/openRin/sdk)，但不包含任何博客业务插件（如 `entries`、`tags`、`comments` 等），专门用于承载轻量级的非博客边缘监控场景。

## Cloudflare Workers 部署

`openRin/stats` 针对 Cloudflare Free Tier 设计，**仅需 Workers + D1 + Queue**，不强依赖 KV、R2 或 Images。

### 资源绑定（`wrangler.jsonc`）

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

### 一键部署与 GitHub Actions 自动化

- **本地部署**：配置好 Wrangler 登录态或 `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` 后，执行 `bun run deploy`。`@openrin/cli` 会自动创建或复用 D1 数据库（默认位置 `apac`，可通过 `D1_LOCATION` 覆盖）与 Queue，应用内核及插件迁移并发布 Worker。
- **GitHub Actions 自动部署**（`.github/workflows/deploy.yml`）：在仓库 Secrets 中配置 `CLOUDFLARE_API_TOKEN` 与 `CLOUDFLARE_ACCOUNT_ID`，推送至 `main` 或手动触发即可部署，并自动对 `/api/v1/health`、`/api/v1/setup/status`、`/api/v1/monitors`、`/api/v1/incidents` 与 `/admin/` 执行冒烟检查。

可选仓库 Variables：

| 变量名 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `WORKER_NAME` | `rin-stats` | Cloudflare Worker 名称 |
| `DB_NAME` | `rin-stats` | D1 数据库名称 |
| `QUEUE_NAME` | `rin-stats-tasks` | Cloudflare Queue 名称 |
| `D1_LOCATION` | `apac`（CLI 默认） | 新建 D1 数据库的区域提示 |
| `WORKER_CRONS` | `*/5 * * * *` | 巡检 Cron 表达式 |
| `WORKER_CUSTOM_DOMAINS` | 空 | 逗号分隔的自定义域名列表（例如 `status.example.com`） |
| `RIN_PLUGINS` | 空 | 构建期额外注入的社区插件或主题列表 |

> [!TIP]
> 部署完成后访问 `/admin/` 完成首次初始化引导，即可开始添加拨测目标、配置告警渠道并自定义状态页外观。

## 内置插件与核心能力

应用由 7 个通用平台插件与 4 个状态页业务/主题插件组成：

| 插件 ID | 来源 | 类型 | 是否锁定 | 核心职责 |
| :--- | :--- | :--- | :--- | :--- |
| `admin-console` | `@openrin/plugin-admin-console` | 平台插件 | 是 | 管理后台外壳、仪表盘、常规设置与系统通知 |
| `auth` | `@openrin/plugin-auth` | 平台插件 | 是 | 认证会话、JWT/Token、RBAC 角色权限与初始化引导 |
| `renderer-jsx` | `@openrin/plugin-renderer-jsx` | 平台插件 | 是 | Sync Micro-JSX SSR 渲染器与页面管线 |
| `modules` | `@openrin/plugin-modules` | 平台插件 | 是 | 运行时模块启停管理（`/api/v1/admin/modules`） |
| `themes` | `@openrin/plugin-themes` | 平台插件 | 否 | 主题切换与主题配置表单（`/api/v1/admin/theme`） |
| `notifications` | `@openrin/plugin-notifications` | 平台插件 | 否 | 统一通知中心：Webhook（HMAC-SHA256 签名）与邮件告警渠道、队列投递与审计日志 |
| `mcp` | `@openrin/plugin-mcp` | 平台插件 | 否 | JSON-RPC `/api/mcp` 端点，统一暴露各插件注册的 MCP 工具 |
| `monitors` | `plugins/monitors` | 业务插件 | 是 | HTTP 拨测目标管理、Cron + Queue 定时探测、状态变更事件与仪表盘概览组件 |
| `incidents` | `plugins/incidents` | 业务插件 | 否 | 故障事件自动开启/恢复、入站告警邮件解析、时间线记录与后台处置动作 |
| `status-page` | `plugins/status-page` | 业务插件 | 是 | 公开状态看板（`/`）、故障历史与详情页、实时心跳片段与动态 SVG 徽章 |
| `status` | `plugins/theme-status` | 主题插件 | 否 | `Edge Status` 极简运维主题（暗色模式、紧凑视图与高对比度状态卡片） |

> [!NOTE]
> `lockedPlugins` 中的 6 个插件无法在后台被停用，确保状态页与拨测主干始终可用；`incidents`、`notifications`、`mcp`、`themes` 与 `status` 主题均支持按需启停或替换。

## 端到端数据流

```mermaid
flowchart LR
    Cron["Cron 触发 (*/5 * * * *)"] --> Sched["monitors:schedule"]
    Sched --> Queue["TASK_QUEUE (max_batch_size: 1)"]
    Queue --> Probe["monitors:probe HTTP 拨测"]
    Probe --> D1["D1 (status_monitors / status_checks)"]
    Probe -->|"monitor:status-changed"| Inc["incidents 自动开单/自动恢复"]
    Probe -->|"monitor.down / monitor.recovered"| Notif["notifications 队列投递"]
    Email["Cloudflare Email Routing"] --> IncEmail["incidents:inbound-alert"]
    IncEmail --> Inc
    Inc -->|"incident.opened / incident.resolved"| Notif
    D1 --> SSR["status-page SSR + /_live/ status:pulse + /badge/*.svg"]
    D1 --> API["REST API (/api/v1/monitors, /api/v1/incidents) & MCP (/api/mcp)"]
```

1. **边缘巡检与队列解耦**：Cloudflare Cron 触发 `monitors:schedule`，为每个启用的监控目标向 `TASK_QUEUE` 投递一条 `monitors:probe` 消息。队列配置 `max_batch_size: 1`，每条探测在独立的 Worker 调用与 10ms CPU 预算内执行（生产代码不使用 `waitUntil`）。
2. **事件驱动的故障流转**：拨测状态变化时，`monitors` 在 EventBus 广播 `monitor:status-changed` 并发送 `monitor.down` / `monitor.recovered` 通知；`incidents` 监听该事件自动开单或恢复，并进一步发送 `incident.opened` / `incident.resolved`。
3. **入站邮件告警**：Worker 暴露 Cloudflare Email Routing `email()` 处理器，将告警邮件路由至 `incidents:inbound-alert`，自动解析严重级别与 `[monitor:<slug>]` 标签并建单。
4. **缓存失效与局部实时更新**：每次拨测、建单或后台写操作均推进全局缓存纪元 `cache.epoch`；首页嵌入 `data-cf-live="status:pulse"` 片段，通过 `/_live/` 以 15 秒短缓存刷新实时在线计数与 UTC 时间。

## 文档导航

- [服务监控插件（`monitors`）](./monitors.md)
- [故障事件插件（`incidents`）](./incidents.md)
- [公开状态页与徽章（`status-page`）](./status-page.md)
- [Status 主题（`theme-status`）](./theme-status.md)

<details>
<summary>开发者参考：本地开发、无环分层架构与 rin.config.ts</summary>

### 本地开发与测试

环境要求：[Bun](https://bun.sh/) `1.4.5+` 与 Wrangler `4+`。

```bash
# 安装依赖
bun install

# 应用核心 D1 数据库迁移（本地模拟数据库）
bun run db:migrate:local

# 同步插件清单并启动本地 Worker 开发服务器（等价于 bun run dev:status）
bun run dev
```

常用开发脚本（定义于根 `package.json`）：

| 命令 | 底层执行 | 说明 |
| :--- | :--- | :--- |
| `bun run dev` / `bun run dev:status` | `openrin dev` | 启动本地 Cloudflare Worker + 公开状态页开发服务 |
| `bun run dev:admin` | `openrin dev --admin` | 启动独立 Admin SPA Vite 开发服务（支持热更新） |
| `bun run plugins:sync` | `openrin sync` | 重新扫描 `rin.config.ts` 并生成 `.rin/generated/*` |
| `bun run build` | `openrin build` | 同步插件、构建 Admin SPA 与 Worker 产物到 `.rin/dist/` |
| `bun run check` | `turbo check && openrin check-i18n` | 并行执行全仓 TypeScript 类型检查与多语言词条校验 |
| `bun run lint` / `bun run lint:fix` | `biome check . && openrin check-styles && openrin check-guards` / `biome check --write .` | Biome 代码格式与静态规则检查、样式与安全守卫（及自动修复） |
| `bun run test` | `bun test plugins/ tests/` | 运行徽章单元测试与全链路状态页 E2E 测试 |
| `bun run db:migrate:local` | `wrangler d1 migrations apply DB --local` | 向本地 D1 应用 `@openrin/db` 核心内核迁移 |
| `bun run deploy` | `openrin deploy` | 构建、自动初始化/迁移 D1 与 Queue 并部署 Worker |

> **端到端测试验证**：`tests/server/status-profile-e2e.test.ts` 使用内存 `bun:sqlite` 模拟 D1，完整验证零博客路由（`/api/v1/entries` 返回 `404`）、声明式资源 CRUD、Cron → Queue → 故障自动开启与恢复、HMAC-SHA256 Webhook 签名投递、入站告警邮件解析、`status-page` SSR 与 SVG 徽章渲染、MCP 工具调用，以及动态关闭 `notifications` 模块后的静默隔离。

### 零 `apps/` 架构与无环分层

整个仓库没有本地 `apps/` 或 `scripts/` 目录。应用宿主与运行时胶水代码全部由 `rin.config.ts` 驱动 `@openrin/cli` 在 `.rin/generated/*` 与 `.rin/dist/*` 中动态合成，整体遵循严格向下的无环依赖图（Acyclic DAG）：

```mermaid
flowchart TB
    L1["Layer 1: 基础原语 (@openrin/contracts, jsx, i18n, db, ui, plugin-kernel)"]
    L2["Layer 2: 边缘内核 (@openrin/edge-core)"]
    L3["Layer 3: 运行时与 SDK (@openrin/core, theme-sdk, admin-runtime, admin-ui, server)"]
    L4["Layer 4: 插件组合 (7 个 @openrin/plugin-* 平台插件 + 4 个 plugins/* 业务插件)"]
    L5["Layer 5: 动态宿主 (rin.config.ts -> @openrin/cli -> @openrin/web-host & @openrin/admin-app)"]
    L1 --> L2 --> L3 --> L4 --> L5
```

运行 `openrin sync` 或 `openrin build` 时，`@openrin/cli` 读取 `rin.config.ts` 与各插件 `rin.plugin.json`，生成：

- `worker-entry.ts`：调用 `@openrin/web-host` 的 `createWorkerHandler(...)`，注入主题、服务端/SSR 插件、功能清单、锁定模块列表与 AOT 分发器。
- `api-dispatch.ts`：依据 `serverCapabilities` 生成 `resolveRoutePluginIds`、`isPublicReadPath`，以及事件/定时任务/队列/入站邮件 AOT 列表（`API_EVENT_SUBSCRIBERS`、`API_CRON_PLUGIN_IDS`、`API_QUEUE_PLUGIN_IDS`、`API_EMAIL_PLUGIN_IDS`）。
- `admin-entry.ts` / `admin-plugins.ts`：调用 `@openrin/admin-app` 的 `mountAdminApp(...)`，挂载管理后台 Vue 3 SPA 与插件扩展位。
- `server-plugins.ts` / `ssr-plugins.ts` / `main.less`：静态打包插件入口与样式表，满足 Cloudflare Workers `no_bundle: true` 与 ESModule 部署规范。

由于未引入任何博客插件，`/api/v1/entries` 等博客路由在运行时天然不存在（返回 `404`）。

### `rin.config.ts` 插件编排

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
