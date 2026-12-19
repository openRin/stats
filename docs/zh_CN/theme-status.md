# Status 主题

`theme-status`（插件 ID `status`，显示名称 `Edge Status`）是 OpenRin Stats 默认的极简运维状态页主题。它提供毛玻璃粘性顶栏、高对比度浅色/暗色双模式、零闪烁首屏暗色水合、大屏紧凑模式，以及与宿主协同的多语言和亮暗切换。

## 主题配置项

安装启用后，可在管理后台「主题设置」中直接配置以下 4 项（定义于 `themeStatusSettingsSchema`）：

| 配置键（`key`） | 类型 | 默认值 | 生效位置与行为 |
| :--- | :--- | :--- | :--- |
| `brandTagline` | `text` | `""` | 显示在顶栏站点名称下方的小号副标题；留空时不渲染 |
| `showLatency` | `boolean` | `true` | 控制 `status-page` 首页是否显示每个监控目标的最新毫秒级延迟 |
| `compactMode` | `boolean` | `false` | 开启后在 `<html>` 上附加 `is-compact` 类名，压缩间距，适合大屏运维墙展示 |
| `footerText` | `text` | `""` | 自定义页脚版权或运维说明文本；留空时展示多语言默认文案 |

也可以通过管理接口批量更新：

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

## CSS 变量与配色覆写

`plugins/theme-status/src/styles.less` 直接在 `html.theme-status` 与 `html.theme-status.dark` 下声明 `--status-*` 色板变量，并映射至 `--rin-*` 语义变量（直接消费 CSS 自定义属性，使状态页组件在浅/暗模式下自动对齐）：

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

快速覆写品牌主色与容器宽度：

```less
html.theme-status {
  --status-accent: #2563eb;
  --status-container: 72rem;
}

html.theme-status.dark {
  --status-accent: #60a5fa;
}
```

<details>
<summary>开发者参考：清单、defineTheme 契约、布局外壳与自定义主题示例</summary>

### 清单与能力声明（`plugins/theme-status/rin.plugin.json`）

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

无 `serverCapabilities`、无 API 路由、无数据库表与迁移。`locked: false` 允许管理员切换或替换为自定义主题。

### `defineTheme` 导出与非博客回退

`theme-status` 仅依赖 `@openrin/contracts`、`@openrin/i18n/routing`、`@openrin/jsx`、`@openrin/theme-sdk` 与 `@openrin/ui/ssr`，绝不直接访问 D1 或 `cloudflare:workers`：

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

由于公开路由均由 `status-page` 通过 `ssr.addPage` 注册并套用 `theme.Layout`，博客默认页面槽位统一轻量回退至 `StatusNotFound`。

### `StatusLayout` 与零闪烁暗色水合

- **`<head>` 元信息**：自动按 `.webp` / `.png` / `.svg` / `.ico` 推断 favicon MIME 类型（由服务端动态提供 `/apple-touch-icon.png`），输出 `canonical`、Open Graph 与多语言 `hreflang` 标签。
- **粘性顶栏与无障碍**：左侧优先使用 `site.siteAvatar || site.siteFavicon`（对 `/blob/_site/*` 复用 `size="full"` 以共享缓存 URL）；右侧渲染主导航与 `headerActions`；顶部提供跳至正文链接 `.sr-only.status-skip-link` -> `#main`。
- **零闪烁暗色脚本**：偏好持久化于 `localStorage["rin-theme-mode"]`（`"auto"` | `"light"` | `"dark"`）。`HEAD_THEME_SCRIPT` 在首屏绘制前同步设置 `data-color-preference`、`data-color-mode` 与 `.dark`；`BODY_THEME_SCRIPT` 仅在偏好为 `"auto"` 时监听系统色彩变化。

### 开发企业专属状态页主题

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

</details>
