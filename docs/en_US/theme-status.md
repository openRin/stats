# Status Theme

`theme-status` (plugin ID `status`, display name `Edge Status`, package `@openrin/plugin-theme-status`, directory `plugins/theme-status`) is the default operational status theme for OpenRin Stats. It provides a translucent sticky top bar, high-contrast light and dark palettes, zero-FOUC dark-mode hydration, compact layout mode, and seamless integration with `@openrin/web-host`'s `headerActions` for language and color mode switching.

## Purpose & Architecture

### Directory Layout

```text
plugins/theme-status/
├── rin.plugin.json       # Theme manifest (kind: "theme", id: "status")
├── package.json
└── src/
    ├── index.tsx         # Theme entrypoint: defineTheme(...) & 404 fallback page
    ├── meta.ts           # Theme metadata (themeStatusMeta) & settingsSchema
    ├── Layout.tsx        # Complete HTML document shell (StatusLayout)
    ├── labels.ts         # 4-locale UI labels for skip link, primary nav & footer
    ├── theme-script.ts   # Zero-FOUC head hydration & OS prefers-color-scheme listener
    └── styles.less       # Design token mappings, light/dark palettes & layout rules
```

### Theme SDK Contract & Non-Blog Design

`theme-status` adheres strictly to the OpenRin theme boundary—importing only `@openrin/contracts`, `@openrin/i18n/routing`, `@openrin/jsx`, `@openrin/theme-sdk`, and `@openrin/ui/ssr` (never D1 or `cloudflare:workers`).

Exported via `defineTheme` in `src/index.tsx`:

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

Because `status-page` owns `/`, `/incidents`, `/incidents/:id`, and `/badge/:slug.svg` via `ssr.addPage` and renders them inside `theme.Layout`, the legacy blog page slots (`Home`, `Entry`, `Archive`) cleanly fall back to `StatusNotFound` (404), keeping the theme bundle minimal and focused on operational dashboards.

## Manifest & Capabilities

`plugins/theme-status/rin.plugin.json`:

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

- No `serverCapabilities`, no API routes, and no database tables or migrations.
- `locked: false` allows operators to install and activate an alternative status theme from the Admin Console.

## Theme Settings Schema (`themeStatusSettingsSchema`)

Defined in `src/meta.ts` and automatically rendered as a settings form by `@openrin/plugin-themes`:

| Key | Type | Default | Behavior |
| :--- | :--- | :--- | :--- |
| `brandTagline` | `text` | `""` | Secondary tagline rendered beneath `site.siteName` in `.status-topbar` when non-empty. |
| `showLatency` | `boolean` | `true` | Consumed by `status-page`'s `OverviewPage` (`site.themeSettings.showLatency !== false`) to show or hide per-monitor millisecond latency. |
| `compactMode` | `boolean` | `false` | Adds the `is-compact` class to `<html>`, tightening topbar, main container, and `.status-shell` vertical spacing for NOC/wallboard displays. |
| `footerText` | `text` | `""` | Custom footer credit or operational notice; falls back to the localized `Powered by Rin Edge Status` string when empty. |

## Layout, Zero-FOUC Color Modes & Design Tokens

### `StatusLayout` (`src/Layout.tsx`)

1. **`<head>` metadata**:
   - Infers favicon MIME types automatically from `.webp`, `.png`, `.svg`, and `.ico` extensions on `<link rel="icon">` (omitting duplicate `<link rel="apple-touch-icon">`, as `@openrin/server` serves `/apple-touch-icon.png` dynamically).
   - Emits `<link rel="canonical">`, Open Graph tags (`og:site_name`, `og:title`, `og:description`, `og:type`, `og:url`), and `<link rel="alternate" hreflang="...">` for every enabled locale.
   - Injects `render.headAssets`, inline `HEAD_THEME_SCRIPT`, and `render.headExtra`.
2. **Sticky top bar (`.status-topbar`)**:
   - Brand lockup: resolves `site.siteAvatar || site.siteFavicon` and renders `<RinImage class="status-brand-logo" />` only when configured (using `size="full"` for `/blob/_site/*` assets so the logo shares the exact HTTP cache URL with `<link rel="icon">`), alongside `site.siteName` and optional `brandTagline`.
   - Right cluster: primary nav links (with localized `aria-label`, `aria-current="page"` driven by `item.active`, and `target="_blank" rel="noopener noreferrer"` for external links) and `@openrin/web-host`'s `headerActions` slot (locale dropdown and light/dark toggle) wrapped in `.status-header-actions`.
3. **Accessibility**: includes a visually hidden skip link (`.sr-only.status-skip-link` → `#main`), `tabindex={-1}` on `<main>`, and a localized `aria-label` on the primary navigation landmark.

### Zero-FOUC Color Mode Hydration (`src/theme-script.ts`)

- Persists preference in `localStorage` under `"rin-theme-mode"` (`"auto"` | `"light"` | `"dark"`, default `"auto"`).
- `HEAD_THEME_SCRIPT` executes synchronously inside `<head>` before first paint, resolving `prefers-color-scheme: dark` and applying `data-color-preference`, `data-color-mode`, and `.dark` on `document.documentElement`.
- `BODY_THEME_SCRIPT` listens for OS `prefers-color-scheme` changes only when the preference is unset or `"auto"`, never overriding manual toggles from `headerActions`.

### CSS Custom Properties (`src/styles.less`)

`styles.less` imports `@openrin/ui/styles/tokens.less` and defines scoped `--status-*` tokens under `html.theme-status` and `html.theme-status.dark`, aliasing them directly to `--rin-*` so `@openrin/ui/ssr` primitives and `status-page` cards stay harmonized across color modes:

| Variable | Light Default | Dark Default (`.dark`) | Role |
| :--- | :--- | :--- | :--- |
| `--status-bg` / `--rin-bg` | `#f8fafc` | `#0b0f17` | Page background canvas |
| `--status-surface` / `--rin-surface` | `#ffffff` | `#111827` | Cards and top bar surface |
| `--status-surface-muted` / `--rin-surface-muted` | `#f1f5f9` | `#1e293b` | Active nav pills & muted controls |
| `--status-border` / `--rin-border` | `rgba(15, 23, 42, 0.08)` | `rgba(248, 250, 252, 0.12)` | Hairline borders & dividers |
| `--status-text` / `--rin-text` | `#0f172a` | `#f8fafc` | Primary foreground text |
| `--status-text-muted` / `--rin-text-muted` | `#64748b` | `#94a3b8` | Secondary metadata text |
| `--status-accent` / `--rin-accent` | `#10b981` | `#34d399` | Brand mark & primary pill button |
| `--status-container` | `60rem` | `60rem` | Max width for header, main & footer |

## Extension & Customization Examples

### 1. Updating Theme Settings via REST API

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

### 2. Building a Custom Branded Status Theme

Create a new theme plugin following the `plugins/theme-status` structure and add it to `plugins` in `rin.config.ts`:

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

### 3. Overriding Accent Color & Container Width

Override `--status-*` tokens in your theme stylesheet—all `status-page` cards and controls inherit them automatically:

```less
html.theme-status {
  --status-accent: #2563eb;
  --status-container: 72rem;
}

html.theme-status.dark {
  --status-accent: #60a5fa;
}
```
