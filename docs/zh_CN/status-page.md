# 公开状态页与徽章

`status-page` 插件（`@openrin/plugin-status-page`）是 OpenRin Stats 的公开 SSR 展示层，无需前端 SPA 框架即可在 Cloudflare 边缘直接渲染服务状态总览页、故障历史与时间线、15 秒短缓存的实时心跳条，以及可嵌入 README 或任意网站的动态 SVG 状态徽章。

## 公开路由与整体状态聚合

| 路由 | 说明 |
| :--- | :--- |
| `/` | 状态总览页：顶部健康横幅、活跃故障、按 `group_name` 分组的 **30 格可用性条形图**与近期已恢复故障（最多 10 条） |
| `/incidents`、`/incidents/:id` | 最近 50 条故障历史列表，以及单个故障的完整更新记录时间线（不存在返回 `404`） |
| `/badge/:slug.svg` | 动态 SVG 状态徽章（支持监控 `slug` 或数字 `id`，`public, max-age=60, s-maxage=120`） |

### 顶部总体健康度判定规则

状态总览页按以下优先级汇总整体状态：

1. 无启用监控目标且无活跃故障 → `empty`（暂未配置监控目标；启用内嵌后台时显示前往 `/admin/resources/monitors/targets` 的引导卡片）
2. 任意启用监控目标为 `down`，**或**任意未解决故障级别为 `critical` → `outage`（存在服务中断故障）
3. 任意启用监控目标为 `degraded`，**或**存在任意未解决故障 → `degraded`（部分服务性能降级）
4. 其余情况 → `operational`（所有系统运行正常）

> [!TIP]
> 每个监控目标右侧会展示可用率 `uptimePct`、可选最新延迟（受主题设置 `showLatency` 控制）和徽章链接；下方固定 30 格 `.status-bars` 不足 30 次采样时自动右侧对齐占位，悬停可查看单次采样状态、延迟与 UTC 时间。

## 在 README 中嵌入 SVG 状态徽章

徽章路由支持两个查询参数：

| 参数 | 可选值 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `style` | `flat` \| `pill` | `flat` | `flat` 为双段圆角渐变徽章；`pill` 为单胶囊描边徽章 |
| `theme` | `dark` \| `light` | `dark` | 适配暗色或浅色文档背景的配色方案 |

```markdown
<!-- 默认双段暗色徽章 -->
![Core API Status](https://status.example.com/badge/core-api.svg)

<!-- 浅色胶囊风格徽章 -->
![Core API Status](https://status.example.com/badge/core-api.svg?style=pill&theme=light)

<!-- 暗色胶囊风格徽章 -->
![Core API Status](https://status.example.com/badge/core-api.svg?style=pill&theme=dark)
```

> [!NOTE]
> 仅在 `operational` 与 `degraded` 状态下追加毫秒级延迟（如 `114ms`）；`down` 与 `unknown` 状态下自动隐藏延迟。

## 实时心跳刷新

首页状态横幅内嵌 `data-cf-live="status:pulse"` 占位容器，页面加载后由 `/_live/batch` 异步刷新（短缓存 15 秒），展示如 `1/1 operational · 0 active incident(s) · 08:15:30 UTC` 的多语言实时摘要（自动识别 URL 语言前缀或 `Accept-Language`）。

<details>
<summary>开发者参考：清单、只读降级、徽章渲染细节与自定义 SSR 页面</summary>

### 清单与路由注册（`plugins/status-page/rin.plugin.json`）

```json
{
  "manifestVersion": 2,
  "id": "status-page",
  "kind": "plugin",
  "name": "Status Page",
  "version": "1.0.0",
  "defaultEnabled": true,
  "ssr": "./src/ssr.tsx",
  "styles": "./src/styles.less"
}
```

纯 SSR 插件（`inject: { required: ["ssr"] }`），无 `serverCapabilities`、无后台脚本、无数据库迁移。

| 类型 | 标识 / 路由 | 优先级 / 顺序 | 缓存 / 模式 |
| :--- | :--- | :--- | :--- |
| 导航项 | `/` | `order: 0` | 多语言动态文案（`Status` / `服务状态` / `服務狀態` / `ステータス`） |
| 导航项 | `/incidents` | `order: 10` | 多语言动态文案（`Incidents` / `故障历史` / `故障歷史` / `インシデント`） |
| SSR 页面 | `status-page:home`（`/`） | `priority: 10` | `mode: "status"` |
| SSR 页面 | `status-page:incidents`（`/incidents`, `/incidents/:id`） | `priority: 10` | `mode: "incidents"` |
| SSR 原始响应 | `status-page:badge`（`/badge/:slug.svg`） | `priority: 20` | `mode: "badge"`，`image/svg+xml; charset=utf-8` |
| 实时片段 | `status:pulse` | `/_live/` 按需加载 | `cacheable: true, maxAge: 15, trustedHtml: true` |

### 只读数据库访问与降级安全

`status-page` **不拥有任何表**，仅对 `status_monitors`、`status_checks`、`status_incidents`、`status_incident_updates` 执行只读查询。所有查询均捕获 `isMissingTableError(err)`，即使停用 `incidents` 插件或未运行对应迁移也不会返回 `500`。

### 动态 SVG 徽章引擎内部细节

- **多语言字宽测量**：固定高度 `24px`、字号 `11.5px`。`measureBadgeTextWidth` 对全角 CJK/Emoji 与窄/宽拉丁字符分别建模，保证中英文服务名贴合边框不溢出。
- **确定性 `<defs>` ID**：使用 FNV-1a 哈希函数 `shortHash` 为 `<clipPath>` 与 `<linearGradient>` 生成唯一前缀，避免同页内嵌多个 SVG 时 ID 冲突。
- **安全与截断**：所有文本经 `escapeXml` 转义，名称超过 32 字符自动截断并追加 `…`。

### 实时片段占位 HTML

```html
<div class="status-live-bar" data-cf-live="status:pulse">
  <span class="status-live-dot" data-state="operational"></span>
  <span>3 monitored service(s)</span>
</div>
```

### 新增自定义 SSR 子页面（例如 `/sla`）

可在 `rin.config.ts` 中并行挂载自定义 SSR 插件，直接复用当前激活主题的 `theme.Layout`：

```tsx
/** @jsxImportSource @openrin/jsx */
import { defineSsrPlugin, type SsrRegistryService } from "@openrin/plugin-kernel/ssr";
import type { RinTheme, ThemeSiteViewModel } from "@openrin/theme-sdk";
import { Container, Text } from "@openrin/ui/ssr";

export default defineSsrPlugin({
  id: "sla-page",
  inject: { required: ["ssr"] },
  apply(ctx) {
    const ssr = ctx.require("ssr") as SsrRegistryService;
    ctx.onDispose(
      ssr.addNavItem(() => ({ label: "SLA", path: "/sla" }), { order: 20 }),
    );
    ctx.onDispose(
      ssr.addPage<{ avgUptime: number }>({
        id: "sla-page:monthly",
        priority: 15,
        mode: "sla",
        match: (path) => (path === "/sla" ? {} : null),
        async load() {
          return { data: { avgUptime: 99.95 } };
        },
        render({ data, theme, site, render, slots }) {
          const Layout = (theme as unknown as RinTheme).Layout;
          return (
            <Layout
              site={site as unknown as ThemeSiteViewModel}
              render={render as never}
              headerActions={slots.headerActions as never}
              title="Monthly SLA"
            >
              <Container>
                <Text as="h1" size="xl" weight="bold">
                  30-Day Uptime: {data.avgUptime}%
                </Text>
              </Container>
            </Layout>
          );
        },
      }),
    );
  },
});
```

### 覆盖状态页样式

`src/styles.less` 消费 `--rin-surface`、`--rin-border`、`--rin-text`、`--rin-text-muted`、`--rin-radius-lg` 等 CSS 变量，并响应 `html.theme-status.is-compact`。自定义主题只需覆写对应变量即可换肤。

</details>
