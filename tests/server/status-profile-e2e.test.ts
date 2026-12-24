import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ModuleStateMap } from "@openrin/contracts";
import { applyPendingMigrations } from "@openrin/db/migrations";
import { loadTranslator } from "@openrin/i18n/async";
import { renderHtmlDocument } from "@openrin/jsx";
import authPlugin from "@openrin/plugin-auth/server";

const adminConsolePlugin = defineServerPlugin({
  id: "admin-console",
  name: "Admin Console",
  description: "Core admin dashboard, general settings, and system notices",
  defaultEnabled: true,
  apply() {},
});

import { createKernel, PluginReconciler } from "@openrin/plugin-kernel";
import { defineServerPlugin } from "@openrin/plugin-kernel/server";
import type {
  SsrLiveFragmentDefinition,
  SsrPageDefinition,
  SsrRegistryService,
} from "@openrin/plugin-kernel/ssr";
import mcpPlugin from "@openrin/plugin-mcp/server";
import notificationsPlugin, {
  NOTIFICATIONS_MIGRATIONS,
} from "@openrin/plugin-notifications/server";
import {
  createApiApp,
  getHostForApp,
  type RegisteredServerPluginEntry,
  type RinEnv,
} from "@openrin/server";
import { hashPassword } from "@openrin/server/crypto";
import { createPublicMetaApp } from "@openrin/server/meta";
import { handleEmail, handleQueue, handleScheduled } from "@openrin/server/runtime";
import { buildThemeNavItems } from "@openrin/theme-sdk";
import { DECLARED_BINDINGS } from "../../.rin/generated/server-plugins.ts";
import incidentsPlugin, { INCIDENTS_MIGRATIONS } from "../../plugins/incidents/src/server.ts";
import monitorsPlugin, { MONITORS_MIGRATIONS } from "../../plugins/monitors/src/server.ts";
import statusPageSsrPlugin from "../../plugins/status-page/src/ssr.tsx";
import { themeStatus } from "../../plugins/theme-status/src/index.tsx";
import { createSqliteD1Mock } from "./d1-mock.ts";

const STATUS_SERVER_PLUGINS: readonly RegisteredServerPluginEntry[] = [
  {
    id: "admin-console",
    defaultEnabled: true,
    locked: true,
    manifest: {
      id: "admin-console",
      name: "Admin Console",
      description: "",
      defaultEnabled: true,
      locked: true,
      slots: [],
    },
    load: () => adminConsolePlugin,
  },
  {
    id: "auth",
    defaultEnabled: true,
    locked: true,
    manifest: {
      id: "auth",
      name: "Auth",
      description: "",
      defaultEnabled: true,
      locked: true,
      slots: [],
    },
    load: () => authPlugin,
  },
  {
    id: "mcp",
    defaultEnabled: true,
    manifest: {
      id: "mcp",
      name: "MCP",
      description: "",
      defaultEnabled: true,
      slots: [],
    },
    load: () => mcpPlugin,
  },
  {
    id: "monitors",
    defaultEnabled: true,
    manifest: {
      id: "monitors",
      name: "Service Monitors",
      description: "",
      defaultEnabled: true,
      slots: [],
    },
    migrations: MONITORS_MIGRATIONS,
    load: () => monitorsPlugin,
  },
  {
    id: "incidents",
    defaultEnabled: true,
    manifest: {
      id: "incidents",
      name: "Incident Desk",
      description: "",
      defaultEnabled: true,
      slots: [],
    },
    migrations: INCIDENTS_MIGRATIONS,
    load: () => incidentsPlugin,
  },
  {
    id: "notifications",
    defaultEnabled: true,
    manifest: {
      id: "notifications",
      name: "Notifications",
      description: "",
      defaultEnabled: true,
      slots: [],
    },
    migrations: NOTIFICATIONS_MIGRATIONS,
    load: () => notificationsPlugin,
  },
];

describe("Profile 2 (status): Edge Status & Alert Desk E2E", () => {
  test("runs full monitor -> incident -> email -> webhook -> SSR status page -> MCP -> disable cycle with zero blog plugins", async () => {
    const sqlite = new Database(":memory:");
    sqlite.exec("PRAGMA foreign_keys = ON;");
    for (const file of ["0000_kernel.sql"]) {
      sqlite.exec(
        readFileSync(
          resolve(import.meta.dir, `../../node_modules/@openrin/db/migrations/${file}`),
          "utf8",
        ),
      );
    }

    const now = new Date().toISOString();
    const pwHash = await hashPassword("admin123456");
    sqlite.run(
      "INSERT INTO users (username, display_name, email, password_hash, role, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'admin', 'active', ?, ?)",
      ["admin", "Admin", "admin@example.com", pwHash, now, now],
    );
    sqlite.run(
      "INSERT INTO site_settings (key, value_json, is_public, updated_at) VALUES ('site.initialized', 'true', 1, ?), ('site.name', ?, 1, ?), ('cache.epoch', '1', 1, ?)",
      [now, JSON.stringify("Edge Status"), now, now],
    );

    const queuedMessages: Array<{ type: string; data: Record<string, unknown> }> = [];
    const db = createSqliteD1Mock(sqlite);
    await applyPendingMigrations(db, [
      ...MONITORS_MIGRATIONS.map((m) => ({
        name: `plugin:monitors:${m.name}`,
        sql: m.sql,
        pluginId: "monitors",
        ownedTables: m.ownedTables,
      })),
      ...INCIDENTS_MIGRATIONS.map((m) => ({
        name: `plugin:incidents:${m.name}`,
        sql: m.sql,
        pluginId: "incidents",
        ownedTables: m.ownedTables,
      })),
      ...NOTIFICATIONS_MIGRATIONS.map((m) => ({
        name: `plugin:notifications:${m.name}`,
        sql: m.sql,
        pluginId: "notifications",
        ownedTables: m.ownedTables,
      })),
    ]);
    const env: RinEnv = {
      DB: db,
      JWT_SECRET: "status-e2e-secret",
      TASK_QUEUE: {
        async send(body: unknown) {
          queuedMessages.push(body as { type: string; data: Record<string, unknown> });
        },
        async sendBatch(batch: Array<{ body: unknown }>) {
          for (const item of batch) {
            queuedMessages.push(item.body as { type: string; data: Record<string, unknown> });
          }
        },
      } as unknown as Queue,
    };

    const app = createApiApp({
      plugins: STATUS_SERVER_PLUGINS,
      declaredBindings: DECLARED_BINDINGS,
    });
    const metaApp = createPublicMetaApp();
    const host = getHostForApp(app)!;

    // 1. Verify blog /v1/entries is genuinely absent (404) & /v1/health exposes only db + queue
    const entriesRes = await app.request("/v1/entries", {}, env);
    expect(entriesRes.status).toBe(404);

    const healthRes = await app.request("/v1/health", {}, env);
    expect(healthRes.status).toBe(200);
    const healthBody = (await healthRes.json()) as {
      ok: boolean;
      declaredBindings?: string[];
    };
    expect(healthBody.ok).toBe(true);
    expect(healthBody.declaredBindings).toEqual(["db", "queue"]);

    // 2. Login as admin & check declarative resource manifest
    const loginRes = await app.request(
      "/v1/auth/login",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ username: "admin", password: "admin123456", mode: "token" }),
      },
      env,
    );
    expect(loginRes.status).toBe(200);
    const { accessToken } = (await loginRes.json()) as { accessToken: string };
    const authHeaders = {
      authorization: `Bearer ${accessToken}`,
      "content-type": "application/json",
    };

    const adminSettingsRes = await app.request("/v1/admin/settings", { headers: authHeaders }, env);
    expect(adminSettingsRes.status).toBe(200);
    const adminSettingsBody = (await adminSettingsRes.json()) as {
      modules: Record<string, boolean>;
    };
    expect(adminSettingsBody.modules.monitors).toBe(true);
    expect(adminSettingsBody.modules.tags).toBeUndefined();
    expect(adminSettingsBody.modules.comments).toBeUndefined();

    const manRes = await app.request("/v1/admin/resources/manifest", { headers: authHeaders }, env);
    expect(manRes.status).toBe(200);
    const { resources } = (await manRes.json()) as {
      resources: Array<{
        pluginId: string;
        id: string;
        i18n?: Record<string, string>;
        columns?: Array<{ key: string; valueLabels?: Record<string, Record<string, string>> }>;
        actions?: Array<{
          id: string;
          i18n?: Record<string, string>;
          confirmI18n?: Record<string, string>;
        }>;
      }>;
    };
    const resKeys = resources.map((r) => `${r.pluginId}/${r.id}`);
    expect(resKeys).toContain("monitors/targets");
    expect(resKeys).toContain("incidents/events");

    const monitorResSpec = resources.find((r) => r.pluginId === "monitors" && r.id === "targets")!;
    expect(monitorResSpec.i18n).toEqual({
      en: "Monitors",
      "zh-CN": "监控目标",
      "zh-TW": "監控目標",
      ja: "監視ターゲット",
    });
    const probeAction = monitorResSpec.actions?.find((a) => a.id === "probe-now");
    expect(probeAction?.i18n).toEqual({
      en: "Probe Now",
      "zh-CN": "立即探测",
      "zh-TW": "立即探測",
      ja: "今すぐ確認",
    });

    const incidentResSpec = resources.find((r) => r.pluginId === "incidents" && r.id === "events")!;
    expect(incidentResSpec.i18n).toEqual({
      en: "Incidents",
      "zh-CN": "故障事件",
      "zh-TW": "故障事件",
      ja: "インシデント",
    });
    const sourceCol = incidentResSpec.columns?.find((c) => c.key === "source");
    expect(sourceCol?.valueLabels?.email?.["zh-CN"]).toBe("告警邮件");
    expect(sourceCol?.valueLabels?.monitor?.ja).toBe("監視アラート");
    const ackAction = incidentResSpec.actions?.find((a) => a.id === "acknowledge");
    expect(ackAction?.i18n?.["zh-CN"]).toBe("确认故障");
    const resolveAction = incidentResSpec.actions?.find((a) => a.id === "resolve");
    expect(resolveAction?.i18n?.["zh-CN"]).toBe("标记恢复");
    expect(resolveAction?.confirmI18n?.["zh-CN"]).toContain("已恢复");
    expect(resolveAction?.confirmI18n?.ja).toContain("解決済み");

    // 2b. D1-only site asset upload (no R2 binding) + GET /blob/_site/...
    const tinyPng = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      "base64",
    );
    const uploadForm = new FormData();
    uploadForm.append("file", new File([tinyPng], "logo.png", { type: "image/png" }));
    const uploadRes = await app.request(
      "/v1/admin/assets/upload",
      {
        method: "POST",
        headers: { authorization: `Bearer ${accessToken}` },
        body: uploadForm,
      },
      env,
    );
    expect(uploadRes.status).toBe(200);
    const { url: uploadedAssetUrl } = (await uploadRes.json()) as { url: string };
    expect(uploadedAssetUrl).toMatch(/^\/blob\/_site\/[a-f0-9]+\.png$/);

    const blobRes = await metaApp.request(uploadedAssetUrl, {}, env);
    expect(blobRes.status).toBe(200);
    expect(blobRes.headers.get("content-type")).toBe("image/png");
    expect(Buffer.from(await blobRes.arrayBuffer())).toEqual(tinyPng);

    // 3. Create monitor (without slug -> auto-slug, enabled: true) + PATCH advanced field + notification channel
    const createMonRes = await app.request(
      "/v1/admin/resources/monitors/targets",
      {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          name: "Core API",
          url: "https://api.status.test/health",
          method: "GET",
          expected_status: 200,
          timeout_ms: 3000,
          group_name: "Production",
          enabled: true,
        }),
      },
      env,
    );
    expect(createMonRes.status).toBe(201);
    const createdMonBody = (await createMonRes.json()) as {
      item: { id: number; slug: string; timeout_ms: number; enabled: boolean };
    };
    expect(createdMonBody.item.slug).toBe("core-api");
    expect(createdMonBody.item.enabled).toBe(true);

    const patchMonRes = await app.request(
      `/v1/admin/resources/monitors/targets/${createdMonBody.item.id}`,
      {
        method: "PATCH",
        headers: authHeaders,
        body: JSON.stringify({ timeout_ms: 4500 }),
      },
      env,
    );
    expect(patchMonRes.status).toBe(200);
    const patchedMonBody = (await patchMonRes.json()) as { item: { timeout_ms: number } };
    expect(patchedMonBody.item.timeout_ms).toBe(4500);

    const createChanRes = await app.request(
      "/v1/admin/notifications/channels",
      {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          name: "Ops Pager",
          providerId: "webhook",
          events: ["incident.opened", "incident.resolved"],
          config: {
            url: "https://hooks.status.test/alert",
            secret: "whsec_test_123",
          },
          enabled: true,
        }),
      },
      env,
    );
    expect(createChanRes.status).toBe(201);

    // 4. Mock fetch: failing probe -> Cron -> Queue -> Incident auto-opened -> Webhook delivered
    const webhookCalls: Array<{
      url: string;
      event: string | null;
      sig: string | null;
      body: string;
    }> = [];
    const origFetch = globalThis.fetch;
    let probeShouldFail = true;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (urlStr === "https://api.status.test/health") {
        return new Response(probeShouldFail ? "Service Unavailable" : "OK", {
          status: probeShouldFail ? 503 : 200,
        });
      }
      if (urlStr === "https://hooks.status.test/alert") {
        const hdrs = new Headers(init?.headers);
        webhookCalls.push({
          url: urlStr,
          event: hdrs.get("x-rin-event"),
          sig: hdrs.get("x-rin-signature"),
          body: String(init?.body ?? ""),
        });
        return new Response("ok", { status: 200 });
      }
      return origFetch(input, init);
    }) as typeof fetch;

    const drainQueue = async () => {
      while (queuedMessages.length > 0) {
        const batchItems = queuedMessages.splice(0, queuedMessages.length);
        await handleQueue(
          {
            messages: batchItems.map((body, idx) => ({
              id: `msg-${idx}`,
              timestamp: new Date(),
              body,
              attempts: 1,
              ack() {},
              retry() {},
            })),
          } as unknown as MessageBatch<unknown>,
          env,
          {} as ExecutionContext,
          STATUS_SERVER_PLUGINS,
          [],
          host,
        );
      }
    };

    try {
      await handleScheduled(
        {} as ScheduledController,
        env,
        {} as ExecutionContext,
        STATUS_SERVER_PLUGINS,
        [],
        host,
      );
      expect(queuedMessages.some((m) => m.type === "monitors:probe")).toBe(true);
      await drainQueue();

      const incListAfterDown = (await (await app.request("/v1/incidents", {}, env)).json()) as {
        items: Array<{ id: number; title: string; status: string; source: string }>;
      };
      expect(incListAfterDown.items).toHaveLength(1);
      expect(incListAfterDown.items[0]!.source).toBe("monitor");
      expect(incListAfterDown.items[0]!.status).toBe("investigating");
      expect(webhookCalls).toHaveLength(1);
      expect(webhookCalls[0]!.event).toBe("incident.opened");
      expect(webhookCalls[0]!.sig).toMatch(/^sha256=[a-f0-9]{64}$/);

      // 5. Recovery probe -> auto-resolves incident -> delivers incident.resolved
      probeShouldFail = false;
      sqlite.run("UPDATE status_monitors SET last_checked_at = ? WHERE slug = 'core-api'", [
        new Date(Date.now() - 120_000).toISOString(),
      ]);
      await handleScheduled(
        {} as ScheduledController,
        env,
        {} as ExecutionContext,
        STATUS_SERVER_PLUGINS,
        [],
        host,
      );
      await drainQueue();

      const incAfterRecovery = (await (await app.request("/v1/incidents", {}, env)).json()) as {
        items: Array<{ status: string }>;
      };
      expect(incAfterRecovery.items[0]!.status).toBe("resolved");
      expect(webhookCalls).toHaveLength(2);
      expect(webhookCalls[1]!.event).toBe("incident.resolved");

      // 6. Inbound alert email -> creates critical email incident
      await handleEmail(
        {
          from: "alerts@sentry.io",
          to: "status@example.com",
          headers: new Headers({
            subject: "[CRITICAL] Redis connection pool exhausted [monitor:core-api]",
          }),
          raw: new ReadableStream({
            start(controller) {
              controller.enqueue(
                new TextEncoder().encode(
                  "Subject: [CRITICAL] Redis\r\n\r\nConnection pool saturated at 100%.",
                ),
              );
              controller.close();
            },
          }),
          rawSize: 64,
          setReject() {},
          async forward() {},
        },
        env,
        {} as ExecutionContext,
        STATUS_SERVER_PLUGINS,
        [],
        host,
      );
      await drainQueue();

      const incAfterEmail = (await (await app.request("/v1/incidents", {}, env)).json()) as {
        items: Array<{ id: number; source: string; severity: string; monitor_slug: string | null }>;
      };
      expect(incAfterEmail.items).toHaveLength(2);
      expect(incAfterEmail.items[0]!.source).toBe("email");
      expect(incAfterEmail.items[0]!.severity).toBe("critical");
      expect(incAfterEmail.items[0]!.monitor_slug).toBe("core-api");

      // 7. status-page SSR: /, /incidents, /incidents/:id, /badge/:slug.svg, and status:pulse
      const ssrKernel = createKernel();
      const ssrPages = new Map<string, SsrPageDefinition<unknown>>();
      const ssrLive = new Map<string, SsrLiveFragmentDefinition>();
      const ssrNav: Array<{ label: string; path: string }> = [];
      const ssrReg: SsrRegistryService = {
        addPage: (def) => {
          ssrPages.set(def.id, def as SsrPageDefinition<unknown>);
          return () => {
            ssrPages.delete(def.id);
          };
        },
        addSlot: () => () => {},
        addNavItem: (provider) => {
          const item = provider({});
          if (item) ssrNav.push(item);
          return () => {};
        },
        addLiveFragment: (name, def) => {
          ssrLive.set(name, def);
          return () => {
            ssrLive.delete(name);
          };
        },
        registerEnhancerTrigger: () => () => {},
        extendPageBatch: () => () => {},
      };
      ssrKernel.provide("ssr", ssrReg);
      const ssrReconciler = new PluginReconciler(ssrKernel);
      ssrReconciler.register({
        id: "status-page",
        defaultEnabled: true,
        load: () => statusPageSsrPlugin,
      });
      await ssrReconciler.reconcile({ "status-page": true });

      const t = await loadTranslator("en");
      const siteConfig = {
        siteName: "Edge Status",
        siteDescription: "Global edge health",
        siteAvatar: "",
        siteFavicon: "",
        footerHtml: "",
        initialized: true,
        activeThemeId: "classic",
        themeSettings: {},
        i18n: {
          defaultLocale: "en" as const,
          enabledLocales: ["en" as const],
          showUntranslatedInList: true,
        },
        modules: {
          monitors: true,
          incidents: true,
          "status-page": true,
          notifications: true,
        } as unknown as ModuleStateMap,
        cacheEpoch: 1,
        pageSize: 10,
      };
      const navItems = buildThemeNavItems(siteConfig, "en", "/", t, ssrNav);
      expect(navItems.map((n) => n.label)).toEqual(["Status", "Incidents"]);
      expect(navItems[0]?.active).toBe(true);
      expect(navItems[1]?.active).toBe(false);

      const customNavItems = buildThemeNavItems(
        {
          ...siteConfig,
          navigation: [
            { id: "/incidents", kind: "builtin", target: "/incidents", visible: true },
            { id: "/", kind: "builtin", target: "/", label: "Overview", visible: true },
            {
              id: "docs",
              kind: "custom",
              label: "Docs",
              href: "https://docs.status.test",
              external: true,
              visible: true,
            },
          ],
        },
        "en",
        "/",
        t,
        ssrNav,
      );
      expect(customNavItems.map((n) => n.label)).toEqual(["Incidents", "Overview", "Docs"]);
      expect(customNavItems[1]?.active).toBe(true);
      expect(customNavItems[2]?.external).toBe(true);

      const siteVm = {
        ...siteConfig,
        embeddedAdminEnabled: true,
        locale: "en" as const,
        defaultLocale: "en" as const,
        enabledLocales: ["en" as const],
        localeLinks: [],
        navItems,
        t,
      };

      const homeDef = ssrPages.get("status-page:home")!;
      const homeLoaded = await homeDef.load(
        {
          path: "/",
          url: new URL("https://status.test/"),
          db: db as never,
          site: {},
          preloadedSite: {},
        },
        {},
      );
      const homeHtml = await renderHtmlDocument(
        homeDef.render({
          data: homeLoaded!.data,
          theme: themeStatus as unknown as Record<string, unknown>,
          site: siteVm as unknown as Record<string, unknown>,
          render: {
            origin: "https://status.test",
            pathname: "/",
            headAssets: null,
            bodyEndAssets: null,
          },
          slots: {},
          renderIsland: (() => null) as never,
          url: new URL("https://status.test/"),
        }) as never,
      );
      expect(homeHtml).toContain("Core API");
      expect(homeHtml).toContain("/badge/core-api.svg");
      expect(homeHtml).toContain('data-cf-live="status:pulse"');
      expect(homeHtml).toContain("theme-status");
      expect(homeHtml).not.toContain("status-locale-group");
      expect(homeHtml).not.toContain("status-mode-switch");
      expect(homeHtml).not.toContain("status-brand-mark");
      expect(homeHtml).not.toContain("status-brand-logo");

      const customNavHtml = await renderHtmlDocument(
        homeDef.render({
          data: homeLoaded!.data,
          theme: themeStatus as unknown as Record<string, unknown>,
          site: { ...siteVm, navItems: customNavItems } as unknown as Record<string, unknown>,
          render: {
            origin: "https://status.test",
            pathname: "/",
            headAssets: null,
            bodyEndAssets: null,
          },
          slots: {},
          renderIsland: (() => null) as never,
          url: new URL("https://status.test/"),
        }) as never,
      );
      expect(customNavHtml).toContain(
        '<a href="https://docs.status.test" class="status-nav-link" target="_blank" rel="noopener noreferrer">Docs</a>',
      );
      expect(customNavHtml).toContain('aria-current="page">Overview</a>');
      expect(customNavHtml.indexOf(">Incidents<")).toBeLessThan(
        customNavHtml.indexOf(">Overview<"),
      );

      const withFaviconHtml = await renderHtmlDocument(
        homeDef.render({
          data: homeLoaded!.data,
          theme: themeStatus as unknown as Record<string, unknown>,
          site: {
            ...siteVm,
            siteFavicon: "/blob/_site/test.webp",
          } as unknown as Record<string, unknown>,
          render: {
            origin: "https://status.test",
            pathname: "/",
            headAssets: null,
            bodyEndAssets: null,
          },
          slots: {},
          renderIsland: (() => null) as never,
          url: new URL("https://status.test/"),
        }) as never,
      );
      expect(withFaviconHtml).toContain("status-brand-logo");
      expect(withFaviconHtml).toContain(
        '<link rel="icon" href="/blob/_site/test.webp" type="image/webp"/>',
      );
      expect(withFaviconHtml).not.toContain("apple-touch-icon");
      expect(withFaviconHtml).toContain(
        '<img class="status-brand-logo" src="/blob/_site/test.webp"',
      );
      expect(withFaviconHtml).not.toContain("/blob/_site/test.webp?w=320");
      expect(withFaviconHtml).not.toContain("status-brand-mark");

      const emailIncidentId = incAfterEmail.items[0]!.id;
      const zhHomeHtml = await renderHtmlDocument(
        homeDef.render({
          data: homeLoaded!.data,
          theme: themeStatus as unknown as Record<string, unknown>,
          site: { ...siteVm, locale: "zh-CN" as const } as unknown as Record<string, unknown>,
          render: {
            origin: "https://status.test",
            pathname: "/zh-cn/",
            headAssets: null,
            bodyEndAssets: null,
          },
          slots: {},
          renderIsland: (() => null) as never,
          url: new URL("https://status.test/zh-cn/"),
        }) as never,
      );
      expect(zhHomeHtml).toContain("存在服务中断故障");
      expect(zhHomeHtml).toContain(`href="/zh-cn/incidents/${emailIncidentId}"`);
      expect(zhHomeHtml).toContain('aria-label="主导航"');
      expect(zhHomeHtml).not.toContain("status-locale-group");
      expect(zhHomeHtml).not.toContain("status-mode-switch");

      const incidentsDef = ssrPages.get("status-page:incidents")!;
      const detailLoaded = await incidentsDef.load(
        {
          path: `/incidents/${emailIncidentId}`,
          url: new URL(`https://status.test/zh-cn/incidents/${emailIncidentId}`),
          db: db as never,
          site: {},
          preloadedSite: {},
        },
        { id: String(emailIncidentId) },
      );
      const zhDetailHtml = await renderHtmlDocument(
        incidentsDef.render({
          data: detailLoaded!.data,
          theme: themeStatus as unknown as Record<string, unknown>,
          site: { ...siteVm, locale: "zh-CN" as const } as unknown as Record<string, unknown>,
          render: {
            origin: "https://status.test",
            pathname: `/zh-cn/incidents/${emailIncidentId}`,
            headAssets: null,
            bodyEndAssets: null,
          },
          slots: {},
          renderIsland: (() => null) as never,
          url: new URL(`https://status.test/zh-cn/incidents/${emailIncidentId}`),
        }) as never,
      );
      expect(zhDetailHtml).toContain('href="/zh-cn/incidents"');
      expect(zhDetailHtml).toContain("来源: 告警邮件");

      const badgeDef = ssrPages.get("status-page:badge")!;
      const badgeLoaded = await badgeDef.load(
        {
          path: "/badge/core-api.svg",
          url: new URL("https://status.test/badge/core-api.svg"),
          db: db as never,
          site: {},
          preloadedSite: {},
        },
        { slug: "core-api" },
      );
      expect(badgeLoaded?.rawResponse?.contentType).toBe("image/svg+xml; charset=utf-8");
      expect(badgeLoaded?.rawResponse?.body).toContain("<svg");
      expect(badgeLoaded?.rawResponse?.body).toContain("Core API");

      const pulseHtml = await ssrLive.get("status:pulse")!.render({
        req: new Request("https://status.test/_live/batch"),
        url: "/",
        params: {},
        db: db as never,
      });
      expect(pulseHtml).toContain("1/1 operational");
      expect(pulseHtml).toContain("1 active incident(s)");

      const pulseEnPrefixHtml = await ssrLive.get("status:pulse")!.render({
        req: new Request("https://status.test/_live/batch", {
          headers: { "accept-language": "zh-CN,zh;q=0.9" },
        }),
        url: "/en",
        params: {},
        db: db as never,
      });
      expect(pulseEnPrefixHtml).toContain("1/1 operational");

      const pulseTwHtml = await ssrLive.get("status:pulse")!.render({
        req: new Request("https://status.test/_live/batch", {
          headers: { "accept-language": "zh-TW,zh;q=0.9" },
        }),
        url: "/",
        params: {},
        db: db as never,
      });
      expect(pulseTwHtml).toContain("1/1 項正常");

      const pulseJaHtml = await ssrLive.get("status:pulse")!.render({
        req: new Request("https://status.test/_live/batch", {
          headers: { "accept-language": "ja,en;q=0.8" },
        }),
        url: "/",
        params: {},
        db: db as never,
      });
      expect(pulseJaHtml).toContain("1/1 稼働中");

      // 8. MCP tools/list & tools/call expose monitors & incidents tools
      const mcpListRes = await app.request(
        "/mcp",
        {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
        },
        env,
      );
      expect(mcpListRes.status).toBe(200);
      const mcpListBody = (await mcpListRes.json()) as {
        result: { tools: Array<{ name: string }> };
      };
      const toolNames = mcpListBody.result.tools.map((tool) => tool.name);
      expect(toolNames).toContain("list_monitors");
      expect(toolNames).toContain("probe_monitor");
      expect(toolNames).toContain("list_incidents");
      expect(toolNames).toContain("create_incident");

      const mcpCallRes = await app.request(
        "/mcp",
        {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 2,
            method: "tools/call",
            params: { name: "list_monitors", arguments: {} },
          }),
        },
        env,
      );
      expect(mcpCallRes.status).toBe(200);
      expect(await mcpCallRes.text()).toContain("core-api");

      // 9. Disable notifications -> create incident via MCP -> zero additional webhook calls
      const modPatchRes = await app.request(
        "/v1/admin/modules",
        {
          method: "PATCH",
          headers: authHeaders,
          body: JSON.stringify({ modules: { notifications: false } }),
        },
        env,
      );
      expect(modPatchRes.status).toBe(200);

      const callsBeforeDisable = webhookCalls.length;
      await app.request(
        "/mcp",
        {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 3,
            method: "tools/call",
            params: {
              name: "create_incident",
              arguments: { title: "Manual drill", severity: "minor" },
            },
          }),
        },
        env,
      );
      await drainQueue();
      expect(webhookCalls).toHaveLength(callsBeforeDisable);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
