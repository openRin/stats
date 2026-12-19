# Status Theme

`theme-status` (plugin ID `status`, display name `Edge Status`) is the default operational status theme for OpenRin Stats. It features a translucent sticky top bar, high-contrast light and dark palettes, zero-FOUC dark-mode hydration, compact wallboard mode, and native integration with host locale and theme controls.

## Theme Settings

Configure these 4 options directly under **Admin → Theme Settings** (defined in `themeStatusSettingsSchema`):

| Key | Type | Default | Behavior |
| :--- | :--- | :--- | :--- |
| `brandTagline` | `text` | `""` | Secondary tagline rendered beneath `site.siteName` in the top bar when non-empty |
| `showLatency` | `boolean` | `true` | Controls whether `status-page` displays per-monitor millisecond latency |
| `compactMode` | `boolean` | `false` | Adds `is-compact` to `<html>`, tightening spacing for NOC/wallboard displays |
| `footerText` | `text` | `""` | Custom footer credit or operational notice; falls back to localized defaults when empty |

You can also update them via the Admin API:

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

## CSS Variables & Palette Overrides

`plugins/theme-status/src/styles.less` directly declares `--status-*` tokens under `html.theme-status` and `html.theme-status.dark` and aliases them to `--rin-*` semantic custom properties so all status components stay harmonized across color modes:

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

Quickly override accent color and container width in a derived theme stylesheet:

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
<summary>Developer Reference: Manifest, defineTheme Contract, Layout Shell & Custom Themes</summary>

### Manifest & Capabilities (`plugins/theme-status/rin.plugin.json`)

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

No `serverCapabilities`, no API routes, and no database tables or migrations. `locked: false` lets operators swap in an alternative theme from Admin.

### `defineTheme` Export & Non-Blog Fallbacks

`theme-status` depends only on `@openrin/contracts`, `@openrin/i18n/routing`, `@openrin/jsx`, `@openrin/theme-sdk`, and `@openrin/ui/ssr` (never D1 or `cloudflare:workers`):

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

Because `status-page` registers `/`, `/incidents`, `/incidents/:id`, and `/badge/:slug.svg` via `ssr.addPage` inside `theme.Layout`, unused blog slots cleanly fall back to `StatusNotFound`.

### `StatusLayout` & Zero-FOUC Color Modes

- **`<head>` metadata**: Infers favicon MIME types for `.webp` / `.png` / `.svg` / `.ico` (while the server serves `/apple-touch-icon.png` dynamically), emits `canonical`, Open Graph tags, and localized `hreflang` links.
- **Sticky top bar & A11y**: Resolves `site.siteAvatar || site.siteFavicon` (`size="full"` on `/blob/_site/*` to share cache URLs with `<link rel="icon">`), renders primary nav + `headerActions`, and includes a skip link (`.sr-only.status-skip-link` → `#main`).
- **Zero-FOUC script**: Persists preference in `localStorage["rin-theme-mode"]` (`"auto"` | `"light"` | `"dark"`). `HEAD_THEME_SCRIPT` sets `data-color-preference`, `data-color-mode`, and `.dark` before first paint; `BODY_THEME_SCRIPT` tracks OS changes only when preference is `"auto"`.

### Building a Custom Branded Status Theme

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
