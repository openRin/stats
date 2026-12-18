# Rin Stats — 边缘状态监控与告警台

[English](./README.md) | [简体中文](./README_zh_CN.md)

基于 Cloudflare Workers + D1 + Queue 与 [`@openrin/*` SDK](https://github.com/openRin/sdk) 构建的轻量级服务监控、故障事件台与公开状态页系统——零博客插件、零本地 `apps/` 与 `scripts/` 目录。

## 架构与内置插件（11 个）

由 `rin.config.ts` 编排 7 个来自 `@openrin/plugin-*` SDK 的平台插件与 4 个 `plugins/*` 领域插件，通过 `@openrin/cli`（`openrin sync|build|dev|deploy`）动态生成 `.rin/generated/*` 与 `.rin/dist/*` 并驱动 `@openrin/web-host` 与 `@openrin/admin-app`：

- **状态页业务插件（`plugins/*`）**：
  - **`monitors`**（[文档](./docs/zh_CN/monitors.md)）：D1 拨测目标管理、Cron + Queue 定时巡检、`monitor.down` / `monitor.recovered` 通知事件、仪表盘概览卡片与 MCP 工具。
  - **`incidents`**（[文档](./docs/zh_CN/incidents.md)）：基于拨测事件与 Cloudflare Email Routing 入站告警邮件的自动化故障流转、后台批量处置、`incident.opened` / `incident.resolved` 通知与 MCP 工具。
  - **`status-page`**（[文档](./docs/zh_CN/status-page.md)）：公开 SSR 状态看板（`/`）、故障历史与详情页、实时心跳片段（`status:pulse`）与动态 SVG 状态徽章（`/badge/:slug.svg`）。
  - **`theme-status`**（[文档](./docs/zh_CN/theme-status.md)）：`Edge Status` 极简运维主题（零闪烁暗色模式、紧凑布局与主题配置项）。
- **核心平台底座（`@openrin/plugin-*` SDK）**：`admin-console`、`auth`、`renderer-jsx`、`themes`、`notifications`、`modules`、`mcp`。
- **锁定核心插件**：`admin-console`、`auth`、`renderer-jsx`、`modules`、`monitors`、`status-page`。

## 开发者文档

- [OpenRin Stats 总览](./docs/zh_CN/overview.md)（[English](./docs/en_US/overview.md)）
- [服务监控插件（`monitors`）](./docs/zh_CN/monitors.md)（[English](./docs/en_US/monitors.md)）
- [故障事件插件（`incidents`）](./docs/zh_CN/incidents.md)（[English](./docs/en_US/incidents.md)）
- [公开状态页与徽章（`status-page`）](./docs/zh_CN/status-page.md)（[English](./docs/en_US/status-page.md)）
- [Status 主题（`theme-status`）](./docs/zh_CN/theme-status.md)（[English](./docs/en_US/theme-status.md)）

## 快速开发

```bash
bun install
bun run db:migrate:local
bun run dev
```

## 常用命令

```bash
bun run dev:admin      # 启动独立 Admin SPA 开发服务
bun run plugins:sync   # 同步 rin.config.ts 到 .rin/generated/*
bun run build          # 同步插件、构建 Admin SPA 与 Worker
bun run check          # 全仓 TypeScript 类型检查
bun run lint           # Biome 代码规范检查
bun run test           # 运行全仓单元测试与 E2E 测试
bun run deploy         # 部署到 Cloudflare Workers
```
