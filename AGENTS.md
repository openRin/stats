# AGENTS.md — Rin Stats (`openRin/stats`)

Edge Status & Alert Desk: Cloudflare Workers + D1, Workers-native micro-frameworks, `@openrin/*` SDK (`openRin/sdk`), Vue 3 Admin SPA, Vite 8.

## Commands

`bun run`: `dev` / `dev:status` (Worker), `dev:admin`, `build` / `build:status` (syncs plugins + admin + web), `plugins:sync` / `plugins:sync:status`, `check` (`turbo check && openrin check-i18n`), `lint` (`biome check . && openrin check-styles && openrin check-guards`), `lint:fix`, `test`, `db:migrate:local`, `deploy`.

## Acyclic DAG (strictly downward `@openrin/*`)

1. `@openrin/contracts`, `@openrin/jsx`, `@openrin/i18n`, `@openrin/markdown`, `@openrin/db`, `@openrin/ui` (`./ssr`, `./dom`), `@openrin/plugin-kernel` — foundation packages from `openRin/sdk`.
2. `@openrin/edge-core` — Cloudflare Worker kernel (`drivers`, `static`, `live`, `resources`, `worker`) from `openRin/sdk`.
3. `@openrin/core`, `@openrin/theme-sdk`, `@openrin/admin-runtime`, `@openrin/admin-ui`, `@openrin/server` — runtime & theme SDK packages from `openRin/sdk`.
4. `plugins/*` + `@openrin/plugin-*` (`openRin/sdk`) — 7 shared platform plugins (`admin-console`, `auth`, `renderer-jsx`, `themes`, `notifications`, `modules`, `mcp`) consumed from `@openrin/plugin-*`, plus 4 stats-domain plugins in `plugins/*` (`theme-status`, `monitors`, `incidents`, `status-page`); 6 locked core plugins (`admin-console`, `auth`, `renderer-jsx`, `modules`, `monitors`, `status-page`).
5. `rin.config.ts` + `@openrin/cli` / `@openrin/web-host` / `@openrin/admin-app` — no local `apps/` or `scripts/`; `openrin sync|build|dev|deploy` generates `.rin/generated/*` and `.rin/dist/*`.

## Branching & Release Governance

- Develop on `main` (`dev` is source-only — never publish `dev` to npm on push).
- Release train: `main` → daily `nightly` (when changed) → `release/X.Y` branch (`alpha` → `rc` → `release`). Features land on `main` only; bugfixes land on `main` first and cherry-pick to active `release/*` when applicable.
- Commits: Conventional (`feat:`, `fix:`, `chore:`, `docs:`, `refactor:`, `test:`).

## Issue & PR Fix Protocol

When fixing `#N`:
1. Keep changes strictly localized to the owning plugin/package (`plugins/*`, `tests/`, `docs/`).
2. Verify with full checks (`bun run build && bun run check && bun run lint && bun run test`) and concrete evidence (test output, `curl`, or browser screenshot).
3. Commit with `Fixes #N`, push `main` (and cherry-pick to active `release/*` if applicable).
4. Comment on `#N` in `en_US` with the fix summary, verification evidence, commit SHA(s), and upgrade channel/version.

## Architecture & Engineering Boundaries

- **Files**: Target `<300` lines per non-test source file. No `.mjs` (`.ts`/`.js` only).
- **Frameworks & UI**: Vue 3 (`<script setup lang="ts">`, typed `defineProps`/`defineEmits`) in admin plugins (`@openrin/admin-app` hosts the SPA); zero-Vue vanilla TS for client islands. Never add React. Use `@openrin/jsx` + `@openrin/ui/ssr` (SSR) and `@openrin/ui` `Rin*` (Vue) primitives (`RinSelect`/`RinCheckbox`/`RinFileUpload`, zero-CLS `toast`, `RinDialog`/`RinPopover`) instead of raw flex/grid `<div>`s or native inputs.
- **Icons**: No hand-written `<svg>`. Use `lucide-vue-next` (`:size="N"`, not `width`/`height`) in Vue; `<Icon icon={...} />` (`@openrin/ui/ssr` + `lucide`) in SSR.
- **Styling**: Pure `.less` (no Tailwind). Use host CSS vars (`var(--rin-*)`) directly — NEVER bare-`@import "@openrin/ui/styles/*.less"` in plugins/themes (enforced by `@openrin/cli` build guard). Left accent borders and rounded left-border accents are disallowed by `openrin check-styles` (run in `bun run lint`); non-rounded timelines/citations may opt out via `/* allow-left-border: <reason> */`. `openrin check-styles` also bans `outline` / `outline-offset` / `ring-offset-*` / hard `inset` focus rings on `input` / `textarea` / `select` controls (use `outline: none` + `border-color` shift and optional soft outer `box-shadow: 0 0 0 3px ...` glow).
- **I18N**: Plugin-owned translations live inside each plugin (`src/i18n/` or `src/admin/locales/`) and load lazily via `admin.addLocaleLoader(...)` (or plugin public translator) — never leak plugin strings into core packages.
- **Cache & Edge Guardrails (`openrin check-guards`)**: Run in `bun run lint`; enforces zero `waitUntil()`, zero Node-only/SQLite imports in Worker code, typed `@openrin/server/cache-scope` helpers, zero unexplained empty `catch {}`, zero `name="password"`, zero bare `@openrin/ui/styles/*.less` / Tailwind imports, and zero `.mjs` files. Suppressible rules require `// allow-guard:<rule>: <reason>`.
- **Types & Data**: `strict: true`, avoid `any`. Validate inputs with `@openrin/contracts` (`v`/`validateJson`); query D1 via `@openrin/db` helpers.
- **Workers & Free Tier**: Worker + D1 (`DB`) + Queue (`TASK_QUEUE`, `max_batch_size: 1`) are required (`waitUntil` is banned in production code). Never require KV/Images/R2. Use Workers-native APIs only; no Node-only APIs in Worker/plugin runtime code.
- **HTML & SVG Safety**: All stored/rendered user HTML must pass `sanitizeRenderedHtml` (`@openrin/markdown/edge`); all SVGs must pass `sanitizeSvg` (`@openrin/markdown/edge`).
- **Docs Sync (Mandatory)**: Update bilingual docs in `docs/zh_CN/` and `docs/en_US/` whenever user-facing features, architecture, or plugin manifests change.
