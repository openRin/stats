# Status Page & Badges

The `status-page` plugin (`@openrin/plugin-status-page`) is the public edge SSR presentation layer for OpenRin Stats. Without any client-side SPA framework, it renders the status dashboard, incident history and timelines, a 15-second live-refreshing pulse bar, and dynamic SVG status badges you can embed anywhere.

## Public Routes & Overall Status Rollup

| Route | Purpose |
| :--- | :--- |
| `/` | Status overview: health banner, active incidents, grouped **30-bar uptime sparklines**, and up to 10 recently resolved incidents |
| `/incidents`, `/incidents/:id` | List of the latest 50 incidents plus per-incident update timelines (`404` when not found) |
| `/badge/:slug.svg` | Dynamic SVG badge matching monitor `slug` or numeric `id` (`public, max-age=60, s-maxage=120`) |

### Overall Health Rollup Rules

The top status banner evaluates health in this priority order:

1. No enabled monitors and no active incidents → `empty` ("No Monitors Configured Yet"; links directly to `/admin/resources/monitors/targets` when embedded admin is enabled)
2. Any enabled monitor is `down`, **or** any active incident has `severity === "critical"` → `outage` ("Active Service Outage")
3. Any enabled monitor is `degraded`, **or** any active incident exists → `degraded` ("Partial System Degradation")
4. Otherwise → `operational` ("All Systems Operational")

> [!TIP]
> Each monitor row shows `uptimePct`, optional latency (controlled by theme setting `showLatency`), a status badge, and a link to its SVG badge. Fewer than 30 samples right-align automatically with empty placeholder bars; hovering reveals status, latency, and UTC timestamp.

## Embedding SVG Status Badges in READMEs

The badge endpoint accepts two query parameters:

| Query Param | Values | Default | Behavior |
| :--- | :--- | :--- | :--- |
| `style` | `flat` \| `pill` | `flat` | `flat` renders a two-tone split badge; `pill` renders a rounded pill badge |
| `theme` | `dark` \| `light` | `dark` | Matches dark or light host backgrounds |

```markdown
<!-- Default split dark badge -->
![Core API Status](https://status.example.com/badge/core-api.svg)

<!-- Light pill badge -->
![Core API Status](https://status.example.com/badge/core-api.svg?style=pill&theme=light)

<!-- Dark pill badge -->
![Core API Status](https://status.example.com/badge/core-api.svg?style=pill&theme=dark)
```

> [!NOTE]
> Rounded latency (e.g., `114ms`) is appended only for `operational` and `degraded` states; it is intentionally omitted for `down` and `unknown`.

## Live Pulse Bar

The homepage banner embeds a `data-cf-live="status:pulse"` slot refreshed via `/_live/batch` (15-second cache), showing a localized live summary such as `1/1 operational · 0 active incident(s) · 08:15:30 UTC` based on URL locale prefix or `Accept-Language`.

<details>
<summary>Developer Reference: Manifest, Read-Only Fallback, Badge Internals & Custom SSR Pages</summary>

### Manifest & Registrations (`plugins/status-page/rin.plugin.json`)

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

Pure SSR plugin (`inject: { required: ["ssr"] }`) with no `serverCapabilities`, no admin bundle, and no migrations.

| Kind | ID / Route | Order / Priority | Mode / Caching |
| :--- | :--- | :--- | :--- |
| Nav item | `/` | `order: 0` | Localized (`Status` / `服务状态` / `服務狀態` / `ステータス`) |
| Nav item | `/incidents` | `order: 10` | Localized (`Incidents` / `故障历史` / `故障歷史` / `インシデント`) |
| SSR page | `status-page:home` (`/`) | `priority: 10` | `mode: "status"` |
| SSR page | `status-page:incidents` (`/incidents`, `/incidents/:id`) | `priority: 10` | `mode: "incidents"` |
| Raw SSR route | `status-page:badge` (`/badge/:slug.svg`) | `priority: 20` | `mode: "badge"`, `image/svg+xml; charset=utf-8` |
| Live fragment | `status:pulse` | `/_live/` on demand | `cacheable: true, maxAge: 15, trustedHtml: true` |

### Read-Only Database Access & Graceful Fallback

`status-page` **owns zero tables**. It reads `status_monitors`, `status_checks`, `status_incidents`, and `status_incident_updates` defensively, catching `isMissingTableError(err)` so the status page keeps rendering without `500` errors even if `incidents` is disabled or migrations have not run.

### SVG Badge Engine Internals

- **CJK & Latin typography**: Fixed height `24px`, font size `11.5px`. `measureBadgeTextWidth` models full-width CJK/Emoji and narrow/wide Latin characters so labels fit neatly without overflow.
- **Collision-free `<defs>` IDs**: Uses an FNV-1a `shortHash` prefix for `<clipPath>` and `<linearGradient>` IDs so multiple inline badges on one page never clash.
- **Safe XML output**: Escapes metacharacters with `escapeXml` and truncates labels beyond 32 chars with `…`.

### Live Pulse Placeholder Markup

```html
<div class="status-live-bar" data-cf-live="status:pulse">
  <span class="status-live-dot" data-state="operational"></span>
  <span>3 monitored service(s)</span>
</div>
```

### Adding a Sibling SSR Page (e.g., `/sla`)

Register an additional SSR plugin in `rin.config.ts` to reuse the active theme's `theme.Layout`:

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

### Styling & Compact Mode Hooks

All `.status-*` rules in `src/styles.less` consume `--rin-surface`, `--rin-border`, `--rin-text`, `--rin-text-muted`, and `--rin-radius-lg`, and respond to `html.theme-status.is-compact`.

</details>
