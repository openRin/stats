# AGENTS.md — Rin Stats

Edge Status & Alert Desk: Cloudflare Workers + D1, Workers-native micro-frameworks, `@openrin/*` SDK (`openRin/sdk`), Vue 3 Admin SPA, Vite 8.

## Commands

`bun run`: `dev` (Worker), `dev:admin`, `build` (syncs plugins + admin + web), `check`, `lint`, `lint:fix`, `test`, `db:migrate:local`, `deploy`.

## Acyclic DAG (strictly downward `@openrin/*`)

1. `@openrin/contracts`, `@openrin/jsx`, `@openrin/i18n`, `@openrin/markdown`, `@openrin/db`, `@openrin/ui` (`./ssr`, `./dom`), `@openrin/plugin-kernel` — foundation packages from `openRin/sdk`.
2. `@openrin/edge-core` — Cloudflare Worker kernel (`drivers`, `static`, `live`, `resources`, `worker`) from `openRin/sdk`.
3. `@openrin/core`, `@openrin/theme-sdk`, `@openrin/admin-runtime`, `@openrin/admin-ui`, `@openrin/server` — runtime & theme SDK packages from `openRin/sdk`.
4. `plugins/*` — 11 built-in status-desk plugins (`admin-console`, `auth`, `renderer-jsx`, `themes`, `theme-status`, `monitors`, `incidents`, `status-page`, `notifications`, `modules`, `mcp`; 5 locked core plugins: `admin-console`, `auth`, `renderer-jsx`, `modules`, `status-page`) with `rin-plugin.json` (`manifestVersion: 2`).
5. `apps/web`, `apps/admin` — pure dynamic empty shells booting `BUNDLED_ADMIN_PLUGINS`, `BUNDLED_SSR_PLUGINS`, `BUNDLED_SERVER_PLUGINS`, and `BUNDLED_ISLANDS`.

## Rules

- **Files**: Target <300 lines/file. No `.mjs` (`.ts`/`.js` only).
- **Frameworks**: Vue 3 (`<script setup lang="ts">`, typed `defineProps`/`defineEmits`) in `apps/admin` & admin plugins. `apps/web/src/islands/*` is zero-Vue vanilla TS. Never add React.
- **Styling**: Pure `.less` + `@openrin/ui/styles/tokens.less` vars. No Tailwind.
- **UI & Forms**: Use `@openrin/jsx` + `@openrin/ui/ssr` (SSR) and `@openrin/ui` `Rin*` (Vue) layout/UI primitives instead of raw flex/grid `<div>`s, and `RinSelect`/`RinCheckbox`/`RinFileUpload` over native inputs.
- **Feedback & Modals**: Zero-CLS `toast` (`RinToaster`) over inline alerts; `RinDialog`/`RinPopover` over toggled inline form blocks.
- **Icons**: No hand-written `<svg>`. Use `lucide-vue-next` (`:size="N"`, not `width`/`height`) in Vue; `<Icon icon={...} />` (`@openrin/ui/ssr` + `lucide`) in SSR.
- **Types & Data**: `strict: true`, avoid `any`. Validate inputs with `@openrin/contracts` (`v`/`validateJson`); query D1 via `@openrin/db` helpers.
- **Workers & Free Tier**: Worker + D1 (`DB`) + Queue (`TASK_QUEUE`, `max_batch_size: 1`) are required (`waitUntil` is banned in production code). Never require KV/Images/R2. Use Workers-native APIs; no Node-only APIs in Worker code (`apps/web/src`).
- **HTML Safety**: All stored/rendered user HTML or SVG must pass `sanitizeRenderedHtml` (`@openrin/markdown/edge`).
- **Commits**: Conventional (`feat:`, `fix:`, `chore:`, `docs:`, `refactor:`, `test:`).
