# Status 主题

`theme-status`（插件 ID 为 `status`，显示名称 `Edge Status`，包名 `@openrin/plugin-theme-status`，目录 `plugins/theme-status`）是专为 OpenRin Stats 打造的极简运维状态页主题。它提供毛玻璃粘性顶栏、高对比度浅色/暗色双主题、零闪烁（Zero-FOUC）首屏暗色水合、紧凑视图模式以及与 `@openrin/web-host` `headerActions` 原生协同的多语言与暗色切换。

## 定位与架构

### 目录结构

```text
plugins/theme-status/
├── rin.plugin.json       # 主题清单（kind: "theme", id: "status"）
├── package.json
└── src/
    ├── index.tsx         # 主题入口：defineTheme(...) 与 404 回退视图
    ├── meta.ts           # 主题元数据（themeStatusMeta）与后台可配置项 Schema
    ├── Layout.tsx        # 完整 HTML 文档外壳（StatusLayout）
    ├── labels.ts         # 顶栏导航与页脚的 4 语言界面文案
    ├── theme-script.ts   # 首屏防闪烁内联脚本与跟随系统暗色模式监听脚本
    └── styles.less       # 设计 Token 映射、浅色/暗色变量与布局样式
```

### 主题 SDK 契约与非博客定位

`theme-status` 严格遵循 OpenRin 主题分层约束——仅依赖 `@openrin/contracts`、`@openrin/i18n/routing`、`@openrin/jsx`、`@openrin/theme-sdk` 与 `@openrin/ui/ssr`，**绝不直接访问 D1 或 `cloudflare:workers`**。

在 `src/index.tsx` 中通过 `defineTheme` 导出：

```ts
export const themeStatus = defineTheme({
  ...themeStatusMeta,
  assets: {
    stylesheets: ["status"],
  },
  Layout: StatusLayout,
  pages: {
    Home: StatusFallbackPage,
    Entry: StatusFallbackPage,
    Archive: StatusFallbackPage,
    NotFound: StatusNotFound,
  },
});
```

由于 `/`、`/incidents`、`/incidents/:id` 与 `/badge/:slug.svg` 均由 `status-page` 插件通过 `ssr.addPage` 注册并直接套用 `theme.Layout`，主题中保留的博客默认页面槽位（`Home`、`Entry`、`Archive`）统一轻量回退至 `StatusNotFound`（404 视图），不携带任何文章或归档渲染代码。

## 清单与能力声明

`plugins/theme-status/rin.plugin.json`：

```json
{
  "manifestVersion": 2,
  "id": "status",
  "kind": "theme",
  "name": "Edge Status",
  "version": "1.0.0",
  "defaultEnabled": true,
  "locked": false,
  "entry": "./src/index.tsx",
  "meta": "./src/meta.ts",
  "styles": "./src/styles.less"
}
```

- 无 `serverCapabilities`、无 API 路由、无数据库表与迁移文件。
- `locked: false` 表示管理员可在后台启用其他自定义主题替换默认外观。

## 主题配置项（`themeStatusSettingsSchema`）

定义于 `src/meta.ts`，由 `@openrin/plugin-themes` 自动在管理后台渲染配置表单并持久化到站点设置中：

| 配置键（`key`） | 类型 | 默认值 | 生效位置与行为 |
| :--- | :--- | :--- | :--- |
| `brandTagline` | `text` | `""` | 显示在顶栏站点名称下方的小号副标题（`.status-brand-tagline`）；留空时不渲染。 |
| `showLatency` | `boolean` | `true` | 由 `status-page` 首页读取（`site.themeSettings.showLatency !== false`），控制是否显示每个监控目标的最新毫秒级延迟。 |
| `compactMode` | `boolean` | `false` | 开启后在 `<html>` 上附加 `is-compact` 类名，压缩顶栏、主内容区及 `.status-shell` 卡片间距，适合大屏运维墙展示。 |
| `footerText` | `text` | `""` | 自定义页脚版权或运维说明文本；留空时展示多语言默认文案（如 `由 Rin Edge Status 驱动`）。 |

## 文档外壳、暗色模式与样式 Token

### `StatusLayout` 结构（`src/Layout.tsx`）

1. **`<head>` 元信息**：
   - 自动根据 `site.siteFavicon` 后缀推断 MIME 类型（`.webp` / `.png` / `.svg` / `.ico`）输出 `<link rel="icon">`（不重复输出 `apple-touch-icon`，由 `@openrin/server` 动态响应 `/apple-touch-icon.png`）。
   - 自动输出 `<link rel="canonical">`、Open Graph（`og:site_name`、`og:title`、`og:description`、`og:type`、`og:url`）以及多语言 `<link rel="alternate" hreflang="...">`。
   - 渲染 `render.headAssets`、同步内联脚本 `HEAD_THEME_SCRIPT` 与 `render.headExtra`。
2. **粘性顶栏（`.status-topbar`）**：
   - 左侧品牌区：优先取 `site.siteAvatar || site.siteFavicon`，仅在站点配置了头像或图标时通过 `<RinImage class="status-brand-logo" />` 渲染品牌图标（`/blob/_site/*` 资源使用 `size="full"` 以复用与 `<link rel="icon">` 相同的缓存 URL），未配置时仅显示 `site.siteName` 与可选 `brandTagline`。
   - 右侧操作区：主导航（多语言 `aria-label`，依据 `item.active` 标记 `aria-current="page"`，支持外链 `target="_blank" rel="noopener noreferrer"`），以及由 `@openrin/web-host` 统一注入的 `headerActions`（包含多语言切换与浅色/暗色切换按钮，包裹于 `.status-header-actions`）。
3. **无障碍支持**：顶部包含仅屏幕阅读器可见的跳至正文链接（`.sr-only.status-skip-link` -> `#main`），主容器设置 `tabindex={-1}`，主导航具备本地化 `aria-label`。

### 零闪烁暗色模式水合（`src/theme-script.ts`）

- 持久化键名：`localStorage["rin-theme-mode"]`，合法值为 `"auto"`、`"light"`、`"dark"`（缺省 `"auto"`）。
- `HEAD_THEME_SCRIPT` 在 `<head>` 解析阶段同步执行，依据缓存偏好与 `window.matchMedia("(prefers-color-scheme: dark)")` 立即在 `<html>` 上设置 `data-color-preference`、`data-color-mode` 并切换 `.dark` 类，彻底消除首屏白屏闪烁。
- `BODY_THEME_SCRIPT` 仅在用户未手动固定浅色/暗色（即偏好为 `"auto"` 或未设置）时监听操作系统暗色模式切换事件，避免与 `headerActions` 的手动切换按钮冲突。

### CSS 变量体系（`src/styles.less`）

`styles.less` 首先引入 `@openrin/ui/styles/tokens.less`，随后在 `html.theme-status` 与 `html.theme-status.dark` 中声明主题色板，并将其直接映射到 `--rin-*` 基础语义变量，确保所有 `@openrin/ui/ssr` 原语与 `status-page` 卡片在浅/暗模式下自动对齐：

| 变量名 | 浅色模式默认值 | 暗色模式默认值（`.dark`） | 用途 |
| :--- | :--- | :--- | :--- |
| `--status-bg` / `--rin-bg` | `#f8fafc` | `#0b0f17` | 页面画布背景 |
| `--status-surface` / `--rin-surface` | `#ffffff` | `#111827` | 卡片与顶栏表面色 |
| `--status-surface-muted` / `--rin-surface-muted` | `#f1f5f9` | `#1e293b` | 导航激活态与次级背景 |
| `--status-border` / `--rin-border` | `rgba(15, 23, 42, 0.08)` | `rgba(248, 250, 252, 0.12)` | 细分割线与卡片边框 |
| `--status-text` / `--rin-text` | `#0f172a` | `#f8fafc` | 主文字颜色 |
| `--status-text-muted` / `--rin-text-muted` | `#64748b` | `#94a3b8` | 次要与元信息文字颜色 |
| `--status-accent` / `--rin-accent` | `#10b981` | `#34d399` | 品牌高亮色与按钮主色 |
| `--status-container` | `60rem` | `60rem` | 顶栏、主内容与页脚最大宽度 |

## 扩展与定制示例

### 1. 通过管理接口更新主题配置

```bash
curl -X PATCH "https://status.example.com/api/v1/admin/theme" \
  -H "Authorization: Bearer <ACCESS_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{
    "activeThemeId": "status",
    "themeSettings": {
      "brandTagline": "Global Edge Network",
      "showLatency": true,
      "compactMode": true,
      "footerText": "© 2026 Acme Cloud Status"
    }
  }'
```

### 2. 开发企业专属状态页主题

如需完全定制品牌页头或容器宽度，可参考 `plugins/theme-status` 新建主题插件并在 `rin.config.ts` 的 `plugins` 数组中引入：

```tsx
/** @jsxImportSource @openrin/jsx */
import { defineTheme, type ThemeLayoutProps } from "@openrin/theme-sdk";
import { StatusLayout, StatusNotFound, themeStatusSettingsSchema } from "@openrin/plugin-theme-status";

function AcmeStatusLayout(props: ThemeLayoutProps) {
  return <StatusLayout {...props} />;
}

export default defineTheme({
  id: "acme-status",
  name: "Acme Status",
  version: "1.0.0",
  description: "Custom branded status theme for Acme Cloud",
  author: "Acme",
  settingsSchema: themeStatusSettingsSchema,
  assets: { stylesheets: ["acme-status"] },
  Layout: AcmeStatusLayout,
  pages: {
    Home: StatusNotFound as never,
    Entry: StatusNotFound as never,
    Archive: StatusNotFound as never,
    NotFound: StatusNotFound,
  },
});
```

### 3. 仅覆写品牌主色与容器宽度

在衍生主题的 `styles.less` 中覆写 `--status-*` 变量即可，所有状态卡片与按钮都会自动继承：

```less
html.theme-status {
  --status-accent: #2563eb;
  --status-container: 72rem;
}

html.theme-status.dark {
  --status-accent: #60a5fa;
}
```
