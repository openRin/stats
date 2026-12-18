# AGENTS.md — Rin Stats

Edge Status & Alert Desk: Cloudflare Workers + D1, Workers-native micro-frameworks, `@openrin/*` SDK (`openRin/sdk`), Vue 3 Admin SPA, Vite 8.

## Commands

`bun run`: `dev` (Worker), `dev:admin`, `build` (syncs plugins + admin + web), `check`, `lint`, `lint:fix`, `test`, `db:migrate:local`, `deploy`.

## Acyclic DAG (strictly downward `@openrin/*`)

1. `@openrin/contracts`, `@openrin/jsx`, `@openrin/i18n`, `@openrin/markdown`, `@openrin/db`, `@openrin/ui` (`./ssr`, `./dom`), `@openrin/plugin-kernel` — foundation packages from `openRin/sdk`.
2. `@openrin/edge-core` — Cloudflare Worker kernel (`drivers`, `static`, `live`, `resources`, `worker`) from `openRin/sdk`.
3. `@openrin/core`, `@openrin/theme-sdk`, `@openrin/admin-runtime`, `@openrin/admin-ui`, `@openrin/server` — runtime & theme SDK packages from `openRin/sdk`.
4. `plugins/*` + `@openrin/plugin-*` (`openRin/sdk`) — 7 shared platform plugins (`admin-console`, `auth`, `renderer-jsx`, `themes`, `notifications`, `modules`, `mcp`) consumed from `@openrin/plugin-*`, plus 4 stats-domain plugins in `plugins/*` (`theme-status`, `monitors`, `incidents`, `status-page`); 6 locked core plugins (`admin-console`, `auth`, `renderer-jsx`, `modules`, `monitors`, `status-page`).
5. `rin.config.ts` + `@openrin/cli` / `@openrin/web-host` / `@openrin/admin-app` — no local `apps/` or `scripts/`; `openrin sync|build|dev|deploy` generates `.rin/generated/*` and `.rin/dist/*`.

## Rules

- **Files**: Target <300 lines/file. No `.mjs` (`.ts`/`.js` only).
- **Frameworks**: Vue 3 (`<script setup lang="ts">`, typed `defineProps`/`defineEmits`) in admin plugins (`@openrin/admin-app` hosts the SPA). Never add React.
- **Styling**: Pure `.less` + `@openrin/ui/styles/tokens.less` vars. No Tailwind.
- **UI & Forms**: Use `@openrin/jsx` + `@openrin/ui/ssr` (SSR) and `@openrin/ui` `Rin*` (Vue) layout/UI primitives instead of raw flex/grid `<div>`s, and `RinSelect`/`RinCheckbox`/`RinFileUpload` over native inputs.
- **Feedback & Modals**: Zero-CLS `toast` (`RinToaster`) over inline alerts; `RinDialog`/`RinPopover` over toggled inline form blocks.
- **Icons**: No hand-written `<svg>`. Use `lucide-vue-next` (`:size="N"`, not `width`/`height`) in Vue; `<Icon icon={...} />` (`@openrin/ui/ssr` + `lucide`) in SSR.
- **Types & Data**: `strict: true`, avoid `any`. Validate inputs with `@openrin/contracts` (`v`/`validateJson`); query D1 via `@openrin/db` helpers.
- **Workers & Free Tier**: Worker + D1 (`DB`) + Queue (`TASK_QUEUE`, `max_batch_size: 1`) are required (`waitUntil` is banned in production code). Never require KV/Images/R2. Use Workers-native APIs; no Node-only APIs in Worker/plugin runtime code.
- **HTML Safety**: All stored/rendered user HTML or SVG must pass `sanitizeRenderedHtml` (`@openrin/markdown/edge`).
- **Commits**: Conventional (`feat:`, `fix:`, `chore:`, `docs:`, `refactor:`, `test:`).
