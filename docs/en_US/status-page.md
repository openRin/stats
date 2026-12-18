# Status Page & Badges

The `status-page` plugin (package `@openrin/plugin-status-page`, directory `plugins/status-page`) is the public edge SSR presentation layer of OpenRin Stats. Built on Sync Micro-JSX (`@openrin/jsx`) and `@openrin/ui/ssr` without any client-side SPA framework, it renders the public status dashboard, incident history and detail timelines, a live-refreshing `/_live/` pulse bar (`status:pulse`), and dynamic SVG status badges.

## Purpose & Architecture

### Directory Layout

```text
plugins/status-page/
├── rin-plugin.json               # Pure SSR plugin manifest (ssr + styles only)
├── package.json
└── src/
    ├── ssr.tsx                   # SSR plugin entrypoint: nav items, 3 page definitions & 1 live fragment
    ├── styles.less               # Banner, 30-bar sparkline, incident card & timeline styles
    ├── lib/
    │   ├── data.ts               # Read-only D1 loaders (overview, incident list/detail, badge data)
    │   ├── badge.ts              # Dynamic SVG badge renderer (flat split / pill, dark / light)
    │   ├── badge-text.ts         # CJK & proportional Latin width estimator, XML escaping, FNV-1a hash
    │   ├── i18n.ts               # 4-locale UI dictionary (en, zh-CN, zh-TW, ja)
    │   └── live-pulse.ts         # /_live/ live summary HTML renderer
    ├── views/
    │   ├── OverviewPage.tsx      # Public status dashboard view (/)
    │   ├── IncidentsPages.tsx    # Incident history (/incidents) & detail timeline (/incidents/:id)
    │   └── shared.tsx            # Status badge tone mapping & incident summary card
    └── __tests__/
        └── badge.test.ts         # Unit tests for SVG geometry, CJK width, escaping & variants
```

### Page Rendering & Overall Status Rollup

All HTML pages wrap their content inside the active theme's `theme.Layout` (defaulting to `theme-status`), inheriting navigation, dark mode, locale links, and theme settings:

- **Overall health classification (`fetchStatusOverview`)**:
  1. No enabled monitors and no active incidents → `empty` ("No Monitors Configured Yet")
  2. Any enabled monitor is `down`, **or** any active incident has `severity === "critical"` → `outage` ("Active Service Outage")
  3. Any enabled monitor is `degraded`, **or** any active incident exists → `degraded` ("Partial System Degradation")
  4. Otherwise → `operational` ("All Systems Operational")
- **Grouped monitors & 30-bar sparkline**: Enabled monitors are grouped by `groupName`. Each row renders uptime (`uptimePct`), optional latency (controlled by `site.themeSettings.showLatency !== false`), a status badge, a link to `/badge/:slug.svg`, and a fixed 30-slot `.status-bars` grid right-aligned with empty bars (`data-state="empty"`) when fewer than 30 samples exist.
- **Empty-state onboarding**: When no monitors exist and `site.embeddedAdminEnabled` is true, renders a direct button to `/admin/resources/monitors/targets`.

## Manifest & Capabilities

`plugins/status-page/rin-plugin.json`:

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

Because `status-page` is a pure SSR plugin (`defineSsrPlugin` with `inject: { required: ["ssr"] }`), it declares no `serverCapabilities`, no admin bundle, and no migrations.

### Registered Navigation, SSR Pages & Live Fragment

| Kind | ID / Route | Order / Priority | Mode / Caching | Description |
| :--- | :--- | :--- | :--- | :--- |
| Nav item | `/` | `order: 0` | Localized | Primary status page link (`Status` / `服务状态` / `服務狀態` / `ステータス`) |
| Nav item | `/incidents` | `order: 10` | Localized | Incident history link (`Incidents` / `故障历史` / `故障歷史` / `インシデント`) |
| SSR page | `status-page:home` (`/`) | `priority: 10` | `mode: "status"` | Overall banner, active incidents, grouped 30-bar monitors, and up to 10 recently resolved incidents |
| SSR page | `status-page:incidents` (`/incidents`, `/incidents/:id`) | `priority: 10` | `mode: "incidents"` | Up to 50 recent incidents, plus per-incident `status_incident_updates` timeline (`404` if missing) |
| Raw SSR route | `status-page:badge` (`/badge/:slug.svg`) | `priority: 20` | `mode: "badge"`, `image/svg+xml; charset=utf-8`, `public, max-age=60, s-maxage=120` | Dynamic SVG badge matching monitor `slug` or numeric `id` (`404` if not found) |
| Live fragment | `status:pulse` | `/_live/` on demand | `cacheable: true, maxAge: 15, trustedHtml: true` | Hydrates `data-cf-live="status:pulse"` with live operational counts, active incident count, and UTC time |

## Read-Only Database Access & Graceful Fallback

`status-page` **owns zero tables and defines no migrations**. Its loaders in `src/lib/data.ts` and `src/lib/live-pulse.ts` perform read-only queries against `status_monitors`, `status_checks`, `status_incidents`, and `status_incident_updates`.

Every query goes through `safeAll` or catches `isMissingTableError(err)`, ensuring the public status page degrades cleanly without throwing `500` even if `incidents` is disabled or migrations have not been applied yet.

## Dynamic SVG Badge Engine

The route matches `/^\/badge\/([a-z0-9-]+)\.svg$/` and accepts two query parameters:

| Query Param | Values | Default | Behavior |
| :--- | :--- | :--- | :--- |
| `style` | `flat` \| `pill` | `flat` | `flat` renders a two-tone split badge (`rx="6"`) with subtle gradients and sheen; `pill` renders a rounded pill (`rx="11.5"`) with a halo status dot |
| `theme` | `dark` \| `light` | `dark` | Switches palette to fit dark or light host backgrounds |

Implementation highlights (`src/lib/badge.ts` & `src/lib/badge-text.ts`):

- **Accurate CJK & Latin typography**: Fixed height `24px`, font size `11.5px`. `measureBadgeTextWidth` models full-width CJK/Emoji code points alongside narrow/wide Latin characters so labels in English, Chinese, Japanese, or Korean never overflow or leave awkward padding.
- **Collision-free `<defs>` IDs**: Uses an FNV-1a `shortHash` prefix for `<clipPath>` and `<linearGradient>` IDs so multiple inline badges on the same page never clash.
- **Latency display rule**: Appends rounded latency (e.g., `114ms`) only for `operational` and `degraded` states; omits latency for `down` and `unknown`.
- **Safe XML output**: Escapes XML metacharacters via `escapeXml` and truncates labels longer than 32 characters with an ellipsis (`…`).

## Live Pulse Fragment (`status:pulse`)

The homepage banner emits a progressive-enhancement slot:

```html
<div class="status-live-bar" data-cf-live="status:pulse">
  <span class="status-live-dot" data-state="operational"></span>
  <span>3 monitored service(s)</span>
</div>
```

At runtime, `@openrin/edge-core/live` calls `/_live/batch` to refresh the fragment. `renderLivePulseFragment` detects the locale from the URL prefix (`/zh-cn`, `/zh-tw`, `/ja`) or `Accept-Language` header, counts enabled/down monitors and active incidents directly from D1, and returns a 15-second cached snippet such as `1/1 operational · 0 active incident(s) · 08:15:30 UTC`.

## Extension & Customization Examples

### 1. Embedding Dynamic Status Badges

```markdown
<!-- Default split dark badge -->
![Core API Status](https://status.example.com/badge/core-api.svg)

<!-- Light pill badge -->
![Core API Status](https://status.example.com/badge/core-api.svg?style=pill&theme=light)

<!-- Dark pill badge -->
![Core API Status](https://status.example.com/badge/core-api.svg?style=pill&theme=dark)
```

### 2. Adding a Sibling SSR Page (e.g., `/sla`)

Register an additional SSR plugin in `rin.config.ts` to add extra public pages that reuse the active theme layout:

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

### 3. Styling & Compact Mode Hooks

All `.status-*` rules in `src/styles.less` consume semantic CSS variables (`--rin-surface`, `--rin-border`, `--rin-text`, `--rin-text-muted`, `--rin-radius-lg`) and respond to `html.theme-status.is-compact`, allowing any custom theme to restyle the status dashboard purely via design tokens.
