# Rin Stats — 边缘状态监控与告警台

基于 Cloudflare Workers + D1 + Queue 与 [`@openrin/*` SDK](https://github.com/openRin/sdk) 构建的轻量级服务监控与状态页系统。

## 内置插件（11 个）

- **核心底座（来自 `@openrin/plugin-*` SDK）**：`admin-console`（管理控制台）、`auth`（认证与角色）、`renderer-jsx`（SSR 渲染）、`themes`（主题管理）、`notifications`（多渠道告警通知）、`modules`（模块管理）、`mcp`（MCP 工具服务）
- **状态页业务（`plugins/*`）**：`theme-status`（状态页主题）、`monitors`（定时探测与状态监控）、`incidents`（故障事件管理）、`status-page`（公开状态页）
- **应用宿主**：由 `rin.config.ts` 驱动 `@openrin/cli`、`@openrin/web-host` 与 `@openrin/admin-app`，零重复 `apps/` 与 `scripts/`。

## 快速开发

```bash
bun install
bun run dev:status
```

## 常用命令

```bash
bun run build          # 同步插件、构建 Admin SPA 与 Worker
bun run check          # 全仓 TypeScript 类型检查
bun run lint           # Biome 代码规范检查
bun run test           # 运行全仓单元测试与 E2E 测试
bun run deploy         # 部署到 Cloudflare Workers
```
