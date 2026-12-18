# 公开状态页与徽章

`status-page` 插件（包名 `@openrin/plugin-status-page`，目录 `plugins/status-page`）是 OpenRin Stats 的公开 SSR 呈现层。它不依赖前端 SPA 框架，而是基于 Sync Micro-JSX（`@openrin/jsx`）与 `@openrin/ui/ssr` 原语，在 Cloudflare 边缘直接渲染服务状态总览页、故障历史与详情时间线、局部自动刷新的实时心跳片段（`status:pulse`），以及可嵌入 README 或任意网站的动态 SVG 状态徽章。

## 定位与架构

### 目录结构

```text
plugins/status-page/
├── rin.plugin.json               # 纯 SSR 插件清单（仅声明 ssr 与 styles 入口）
├── package.json
└── src/
    ├── ssr.tsx                   # SSR 插件入口：注册导航项、3 组页面路由与 1 个实时片段
    ├── styles.less               # 状态横幅、30 格可用性条形图、故障卡片与时间线样式
    ├── lib/
    │   ├── data.ts               # D1 只读数据加载器（概览、故障列表、故障详情、徽章数据）
    │   ├── badge.ts              # 动态 SVG 徽章渲染器（flat 双段式 / pill 胶囊式，dark / light）
    │   ├── badge-text.ts         # 中日韩宽字符与拉丁比例字宽测量、XML 转义与 FNV-1a 短哈希
    │   ├── i18n.ts               # 4 语言完整文案字典（en, zh-CN, zh-TW, ja）
    │   └── live-pulse.ts         # /_live/ 局部实时状态条 HTML 渲染器
    ├── views/
    │   ├── OverviewPage.tsx      # 首页状态总览视图（/）
    │   ├── IncidentsPages.tsx    # 故障列表页（/incidents）与详情时间线页（/incidents/:id）
    │   └── shared.tsx            # 状态徽章色调映射与故障摘要卡片组件
    └── __tests__/
        └── badge.test.ts         # SVG 几何精度、CJK 字宽、XSS 转义与样式主题单元测试
```

### 页面渲染与整体状态聚合

所有 HTML 页面均通过当前激活主题的 `theme.Layout`（默认 `theme-status`）包裹渲染，并自动遵循多语言路径与站点主题配置：

- **总体健康度判定（`fetchStatusOverview`）**：
  1. 无启用监控目标且无活跃故障 → `empty`（暂未配置监控目标）
  2. 任意启用监控目标为 `down`，**或**任意未解决故障级别为 `critical` → `outage`（存在服务中断故障）
  3. 任意启用监控目标为 `degraded`，**或**存在任意未解决故障 → `degraded`（部分服务性能降级）
  4. 其余情况 → `operational`（所有系统运行正常）
- **分组与 30 格可用性条形图**：启用的监控目标按 `group_name` 分组展示；每个目标右侧展示可用率 `uptimePct`、最新延迟（受主题配置 `site.themeSettings.showLatency !== false` 控制）与状态徽章，下方渲染固定 30 格 `.status-bars`（不足 30 次采样时左侧以 `data-state="empty"` 占位右对齐），悬停可查看每次采样的状态、耗时与 UTC 时间戳。
- **空态引导**：当尚无监控目标且 `site.embeddedAdminEnabled` 为真时，直接呈现前往 `/admin/resources/monitors/targets` 的引导卡片。

## 清单与能力声明

`plugins/status-page/rin.plugin.json`：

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

作为纯 SSR 插件，`status-page` 仅在 `defineSsrPlugin` 中声明 `inject: { required: ["ssr"] }`，不声明 `serverCapabilities`，也没有后台管理脚本或数据库迁移。

### 注册的导航项、SSR 页面与实时片段

| 类型 | 标识 / 路由 | 优先级 / 顺序 | 缓存 / 模式 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| 导航项 | `/` | `order: 0` | 多语言动态文案 | 首页导航（`Status` / `服务状态` / `服務狀態` / `ステータス`） |
| 导航项 | `/incidents` | `order: 10` | 多语言动态文案 | 故障历史导航（`Incidents` / `故障历史` / `故障歷史` / `インシデント`） |
| SSR 页面 | `status-page:home`（`/`） | `priority: 10` | `mode: "status"` | 服务状态总览、活跃故障、分组拨测条形图与近期已恢复故障（最多 10 条） |
| SSR 页面 | `status-page:incidents`（`/incidents`, `/incidents/:id`） | `priority: 10` | `mode: "incidents"` | 最近 50 条故障历史列表，以及单个故障的 `status_incident_updates` 时间线详情（不存在返回 404） |
| SSR 原始响应 | `status-page:badge`（`/badge/:slug.svg`） | `priority: 20` | `mode: "badge"`，`image/svg+xml; charset=utf-8`，`public, max-age=60, s-maxage=120` | 动态 SVG 徽章，支持按监控 `slug` 或数字 `id` 匹配，未找到返回 404 |
| 实时片段 | `status:pulse` | `/_live/` 按需加载 | `cacheable: true, maxAge: 15, trustedHtml: true` | 在首页横幅 `data-cf-live="status:pulse"` 位置注入实时在线数、活跃故障数与当前 UTC 时间 |

## 数据库只读访问与降级安全

`status-page` **不拥有任何表，也不包含迁移文件**。它通过 `src/lib/data.ts` 和 `src/lib/live-pulse.ts` 对 `monitors` 与 `incidents` 插件创建的表执行纯只读查询：

- 读取表：`status_monitors`、`status_checks`、`status_incidents`、`status_incident_updates`。
- **缺表安全降级**：所有查询均经 `safeAll` 或 `try/catch` 捕获 `isMissingTableError(err)`。即使站点停用了 `incidents` 插件或尚未运行对应插件迁移，公开状态页仍可正常渲染而不会返回 500 错误。

## 动态 SVG 状态徽章引擎

路由匹配 `/^\/badge\/([a-z0-9-]+)\.svg$/`，支持两个查询参数：

| 参数 | 可选值 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `style` | `flat` \| `pill` | `flat` | `flat` 为双段圆角渐变徽章（`rx="6"`）；`pill` 为单胶囊描边徽章（`rx="11.5"`） |
| `theme` | `dark` \| `light` | `dark` | 适配暗色或浅色文档背景的配色方案 |

引擎实现细节（`src/lib/badge.ts` 与 `src/lib/badge-text.ts`）：

- **精确几何与多语言字宽**：固定高度 `24px`、字号 `11.5px`。`measureBadgeTextWidth` 对全角 CJK/Emoji 与窄/宽拉丁字符分别建模，保证中文服务名（如「核心博客内容网关」）与英文服务名都能精确贴合边框、不溢出也不留过多空白。
- **确定性 `<defs>` ID**：使用 FNV-1a 哈希函数 `shortHash` 为 `<clipPath>` 与 `<linearGradient>` 生成唯一前缀，确保同一页面内嵌多个 SVG 徽章时 ID 不会冲突。
- **延迟显示规则**：仅在 `operational` 与 `degraded` 状态下追加四舍五入的延迟文本（例如 `114ms`）；`down` 与 `unknown` 状态下自动隐藏延迟，避免展示误导性的失败耗时。
- **安全与截断**：所有文本均通过 `escapeXml` 转义特殊字符，且名称超过 32 个字符时自动安全截断并追加 `…`。

## 实时心跳片段（`status:pulse`）

首页状态横幅内包含占位容器：

```html
<div class="status-live-bar" data-cf-live="status:pulse">
  <span class="status-live-dot" data-state="operational"></span>
  <span>3 monitored service(s)</span>
</div>
```

页面加载后，`@openrin/edge-core/live` 会请求 `/_live/batch` 刷新该区域。`renderLivePulseFragment` 按顺序从 URL 前缀（`/zh-cn`、`/zh-tw`、`/ja`）或 `Accept-Language` 请求头识别语言，实时统计 D1 中 `enabled = 1` 的正常数与未解决故障数，返回如 `1/1 operational · 0 active incident(s) · 08:15:30 UTC` 的短缓存（15 秒）HTML 片段。

## 扩展与定制示例

### 1. 在 README 或文档中嵌入状态徽章

```markdown
<!-- 默认双段暗色徽章 -->
![Core API Status](https://status.example.com/badge/core-api.svg)

<!-- 浅色胶囊风格徽章 -->
![Core API Status](https://status.example.com/badge/core-api.svg?style=pill&theme=light)

<!-- 暗色胶囊风格徽章 -->
![Core API Status](https://status.example.com/badge/core-api.svg?style=pill&theme=dark)
```

### 2. 新增自定义 SSR 子页面或实时片段

开发者可以编写一个独立的 SSR 插件并与 `status-page` 并行挂载在 `rin.config.ts` 中，例如添加 `/sla` 报表页：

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

### 3. 覆盖状态页样式

`src/styles.less` 中的组件样式全部消费 `--rin-surface`、`--rin-border`、`--rin-text`、`--rin-text-muted`、`--rin-radius-lg` 等 Design Tokens，并响应 `html.theme-status.is-compact`。自定义主题只需覆写这些 CSS 变量即可统一换肤，无需修改 `status-page` 源码。
