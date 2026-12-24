import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { applyPendingMigrations } from "@openrin/db/migrations";
import authPlugin from "@openrin/plugin-auth/server";
import { createKernel, PluginReconciler } from "@openrin/plugin-kernel";
import { defineServerPlugin } from "@openrin/plugin-kernel/server";
import mcpPlugin from "@openrin/plugin-mcp/server";
import { createApiApp, type RegisteredServerPluginEntry, type RinEnv } from "@openrin/server";
import { hashPassword } from "@openrin/server/crypto";
import { handleQueue, handleScheduled } from "@openrin/server/runtime";
import incidentsPlugin, { INCIDENTS_MIGRATIONS } from "../../plugins/incidents/src/server.ts";
import {
  executeMonitorProbe,
  type MonitorRow,
  validateMonitorUrl,
} from "../../plugins/monitors/src/server/probe.ts";
import monitorsPlugin, {
  isMonitorDue,
  MONITORS_MIGRATIONS,
} from "../../plugins/monitors/src/server.ts";
import { createSqliteD1Mock } from "./d1-mock.ts";

const adminConsolePlugin = defineServerPlugin({
  id: "admin-console",
  name: "Admin Console",
  description: "Admin Console",
  defaultEnabled: true,
  apply() {},
});

const PLUGINS: readonly RegisteredServerPluginEntry[] = [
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
];

async function createTestEnv(options?: { withQueue?: boolean }) {
  const sqlite = new Database(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON;");
  sqlite.exec(
    readFileSync(
      resolve(import.meta.dir, "../../node_modules/@openrin/db/migrations/0000_kernel.sql"),
      "utf8",
    ),
  );
  const now = new Date().toISOString();
  const pwHash = await hashPassword("admin123456");
  sqlite.run(
    "INSERT INTO users (username, display_name, email, password_hash, role, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'admin', 'active', ?, ?)",
    ["admin", "Admin", "admin@example.com", pwHash, now, now],
  );
  sqlite.run(
    "INSERT INTO site_settings (key, value_json, is_public, updated_at) VALUES ('site.initialized', 'true', 1, ?), ('cache.epoch', '1', 1, ?)",
    [now, now],
  );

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
  ]);

  const queued: Array<{ type: string; data: Record<string, unknown> }> = [];
  const env: RinEnv = {
    DB: db,
    JWT_SECRET: "p1-audit-test-secret-key-32-chars",
    ...(options?.withQueue
      ? {
          TASK_QUEUE: {
            async send(body: unknown) {
              queued.push(body as { type: string; data: Record<string, unknown> });
            },
            async sendBatch(batch: Array<{ body: unknown }>) {
              for (const item of batch) {
                queued.push(item.body as { type: string; data: Record<string, unknown> });
              }
            },
          } as unknown as Queue,
        }
      : {}),
  };

  const app = createApiApp({ plugins: PLUGINS });
  const loginRes = await app.request(
    "/v1/auth/login",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "admin123456", mode: "token" }),
    },
    env,
  );
  const { accessToken } = (await loginRes.json()) as { accessToken: string };
  return { sqlite, db, app, env, queued, accessToken, now };
}

function makeMonitorRow(overrides: Partial<MonitorRow> = {}): MonitorRow {
  return {
    id: 1,
    slug: "api",
    name: "API",
    url: "https://example.com/health",
    method: "GET",
    expected_status: 200,
    timeout_ms: 5000,
    interval_sec: 60,
    group_name: "Core",
    enabled: 1,
    status: "operational",
    last_latency_ms: 50,
    last_status_code: 200,
    last_error: null,
    last_checked_at: null,
    ...overrides,
  };
}

describe("P1 fix 1: public incidents routes & MCP exclude reporter_email", () => {
  test("GET /v1/incidents, GET /v1/incidents/:id, and MCP list_incidents omit reporter_email", async () => {
    const { sqlite, app, env, accessToken, now } = await createTestEnv();
    sqlite.run(
      "INSERT INTO status_incidents (id, title, severity, status, source, monitor_slug, summary, reporter_email, started_at, created_at, updated_at) VALUES (1, 'DB outage', 'critical', 'investigating', 'email', 'core-api', 'Connection timeout', 'secret-ops@private.example', ?, ?, ?)",
      [now, now, now],
    );
    sqlite.run(
      "INSERT INTO status_incident_updates (incident_id, status, message, created_at) VALUES (1, 'investigating', 'Investigating.', ?)",
      [now],
    );

    const listRes = await app.request("/v1/incidents", {}, env);
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as { items: Array<Record<string, unknown>> };
    expect(listBody.items).toHaveLength(1);
    expect("reporter_email" in listBody.items[0]!).toBe(false);
    expect(listBody.items[0]!.title).toBe("DB outage");
    expect(listBody.items[0]!.created_at).toBe(now);
    expect(listBody.items[0]!.updated_at).toBe(now);

    const detailRes = await app.request("/v1/incidents/1", {}, env);
    expect(detailRes.status).toBe(200);
    const detailBody = (await detailRes.json()) as {
      incident: Record<string, unknown>;
      updates: Array<Record<string, unknown>>;
    };
    expect("reporter_email" in detailBody.incident).toBe(false);
    expect(detailBody.incident.title).toBe("DB outage");
    expect(detailBody.updates).toHaveLength(1);

    const mcpRes = await app.request(
      "/mcp",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: "list_incidents", arguments: {} },
        }),
      },
      env,
    );
    expect(mcpRes.status).toBe(200);
    const mcpText = await mcpRes.text();
    expect(mcpText).toContain("DB outage");
    expect(mcpText).not.toContain("reporter_email");
    expect(mcpText).not.toContain("secret-ops@private.example");
  });
});

describe("P1 fix 2: monitors SSRF & bounded redirect validation", () => {
  test("validateMonitorUrl blocks non-http(s), credentials, and private/metadata hosts", () => {
    expect(() => validateMonitorUrl("https://example.com/health")).not.toThrow();
    expect(() => validateMonitorUrl("http://status.example.org:8080/ping")).not.toThrow();

    expect(() => validateMonitorUrl("file:///etc/passwd")).toThrow(/protocol/i);
    expect(() => validateMonitorUrl("ftp://example.com/file")).toThrow(/protocol/i);
    expect(() => validateMonitorUrl("https://user:pass@example.com/health")).toThrow(
      /credentials/i,
    );
    expect(() => validateMonitorUrl("http://127.0.0.1/admin")).toThrow(/Blocked/i);
    expect(() => validateMonitorUrl("http://169.254.169.254/latest/meta-data/")).toThrow(
      /Blocked/i,
    );
    expect(() => validateMonitorUrl("http://[::1]/health")).toThrow(/Blocked/i);
    expect(() => validateMonitorUrl("http://localhost:3000/")).toThrow(/Blocked/i);
    expect(() => validateMonitorUrl("http://metadata.google.internal/")).toThrow(/Blocked/i);
    expect(() => validateMonitorUrl("http://10.0.0.1/internal")).toThrow(/Blocked/i);
    expect(() => validateMonitorUrl("http://192.168.1.1/router")).toThrow(/Blocked/i);
  });

  test("resource create and update reject blocked monitor URLs with 400", async () => {
    const { app, env, accessToken } = await createTestEnv();
    const headers = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    };

    const badCreate = await app.request(
      "/v1/admin/resources/monitors/targets",
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          name: "Metadata",
          url: "http://169.254.169.254/latest/meta-data/",
          enabled: true,
        }),
      },
      env,
    );
    expect(badCreate.status).toBe(400);

    const goodCreate = await app.request(
      "/v1/admin/resources/monitors/targets",
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          name: "Public API",
          url: "https://api.example.com/health",
          enabled: true,
        }),
      },
      env,
    );
    expect(goodCreate.status).toBe(201);
    const { item } = (await goodCreate.json()) as { item: { id: number } };

    const badUpdate = await app.request(
      `/v1/admin/resources/monitors/targets/${item.id}`,
      {
        method: "PATCH",
        headers,
        body: JSON.stringify({ url: "http://127.0.0.1:8080/internal" }),
      },
      env,
    );
    expect(badUpdate.status).toBe(400);
  });

  test("executeMonitorProbe blocks SSRF target without calling fetch", async () => {
    const { sqlite, db } = await createTestEnv();
    sqlite.run(
      "INSERT INTO status_monitors (id, slug, name, url, enabled, status) VALUES (1, 'api', 'API', 'http://169.254.169.254/latest/meta-data/', 1, 'operational')",
    );
    let fetchCalls = 0;
    const fakeFetch = (async () => {
      fetchCalls += 1;
      return new Response("ok", { status: 200 });
    }) as unknown as typeof fetch;

    const monitor = makeMonitorRow({ url: "http://169.254.169.254/latest/meta-data/" });
    const outcome = await executeMonitorProbe(db as never, monitor, fakeFetch);
    expect(fetchCalls).toBe(0);
    expect(outcome.currentStatus).toBe("down");
    expect(outcome.error).toMatch(/Blocked/i);
  });

  test("executeMonitorProbe uses manual redirect, re-checks targets, cancels redirect bodies, and enforces max 3 hops", async () => {
    const { sqlite, db } = await createTestEnv();
    sqlite.run(
      "INSERT INTO status_monitors (id, slug, name, url, enabled, status) VALUES (1, 'api', 'API', 'https://example.com/start', 1, 'operational')",
    );

    // 1. Redirect to blocked host is rejected and body is cancelled
    let blockedFetchCalls = 0;
    let redirectBodyCancelled = false;
    const ssrfRedirectFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      blockedFetchCalls += 1;
      expect(init?.redirect).toBe("manual");
      const stream = new ReadableStream({
        start() {},
        cancel() {
          redirectBodyCancelled = true;
        },
      });
      return new Response(stream, {
        status: 302,
        headers: { Location: "http://127.0.0.1/secret" },
      });
    }) as unknown as typeof fetch;

    const ssrfOutcome = await executeMonitorProbe(
      db as never,
      makeMonitorRow({ id: 1, url: "https://example.com/start" }),
      ssrfRedirectFetch,
    );
    expect(blockedFetchCalls).toBe(1);
    expect(redirectBodyCancelled).toBe(true);
    expect(ssrfOutcome.currentStatus).toBe("down");
    expect(ssrfOutcome.error).toMatch(/Blocked/i);

    // 2. Redirect to disallowed protocol is rejected
    const protoOutcome = await executeMonitorProbe(
      db as never,
      makeMonitorRow({ id: 1, url: "https://example.com/start" }),
      (async () =>
        new Response(null, {
          status: 301,
          headers: { Location: "file:///etc/passwd" },
        })) as unknown as typeof fetch,
    );
    expect(protoOutcome.currentStatus).toBe("down");
    expect(protoOutcome.error).toMatch(/protocol/i);

    // 3. 3 hops succeed, 4 hops fail
    let hopCount = 0;
    const threeHopOutcome = await executeMonitorProbe(
      db as never,
      makeMonitorRow({ id: 1, url: "https://example.com/h0" }),
      (async () => {
        hopCount += 1;
        if (hopCount <= 3) {
          return new Response(null, {
            status: 302,
            headers: { Location: `https://example.com/h${hopCount}` },
          });
        }
        return new Response("ok", { status: 200 });
      }) as unknown as typeof fetch,
    );
    expect(hopCount).toBe(4);
    expect(threeHopOutcome.currentStatus).toBe("operational");

    let tooManyCalls = 0;
    const fourHopOutcome = await executeMonitorProbe(
      db as never,
      makeMonitorRow({ id: 1, url: "https://example.com/r0" }),
      (async () => {
        tooManyCalls += 1;
        return new Response(null, {
          status: 302,
          headers: { Location: `https://example.com/r${tooManyCalls}` },
        });
      }) as unknown as typeof fetch,
    );
    expect(tooManyCalls).toBe(4);
    expect(fourHopOutcome.currentStatus).toBe("down");
    expect(fourHopOutcome.error).toMatch(/Too many redirects/i);
  });
});

describe("P1 fix 3: interval_sec due filtering & bumpCacheEpoch only on status change", () => {
  test("isMonitorDue respects interval_sec and last_checked_at", () => {
    const now = Date.parse("2026-06-01T12:00:00.000Z");
    expect(isMonitorDue({ interval_sec: 300, last_checked_at: null }, now)).toBe(true);
    expect(
      isMonitorDue({ interval_sec: 300, last_checked_at: "2026-06-01T11:56:00.000Z" }, now),
    ).toBe(false);
    expect(
      isMonitorDue({ interval_sec: 300, last_checked_at: "2026-06-01T11:55:00.000Z" }, now),
    ).toBe(true);
    expect(isMonitorDue({ interval_sec: 60, last_checked_at: "invalid-date" }, now)).toBe(true);
  });

  test("monitors:schedule skips non-due monitors (zero enqueues/probes/writes)", async () => {
    const { sqlite, env, queued } = await createTestEnv({ withQueue: true });
    const now = Date.now();
    const recentIso = new Date(now - 30_000).toISOString();
    const staleIso = new Date(now - 400_000).toISOString();

    sqlite.run(
      "INSERT INTO status_monitors (id, slug, name, url, interval_sec, enabled, status, last_checked_at) VALUES (1, 'fresh', 'Fresh', 'https://example.com/fresh', 300, 1, 'operational', ?)",
      [recentIso],
    );
    sqlite.run(
      "INSERT INTO status_monitors (id, slug, name, url, interval_sec, enabled, status, last_checked_at) VALUES (2, 'due', 'Due', 'https://example.com/due', 300, 1, 'operational', ?)",
      [staleIso],
    );
    sqlite.run(
      "INSERT INTO status_monitors (id, slug, name, url, interval_sec, enabled, status, last_checked_at) VALUES (3, 'never', 'Never', 'https://example.com/never', 300, 1, 'unknown', NULL)",
    );

    await handleScheduled({} as ScheduledController, env, {} as ExecutionContext, PLUGINS);
    expect(queued.map((m) => m.data.monitorId)).toEqual([2, 3]);
  });

  test("bumpCacheEpoch is only called when outcome.changed is true (queued and non-queued)", async () => {
    const { sqlite, db, env, queued } = await createTestEnv({ withQueue: true });
    const staleIso = new Date(Date.now() - 120_000).toISOString();
    sqlite.run(
      "INSERT INTO status_monitors (id, slug, name, url, interval_sec, enabled, status, last_checked_at) VALUES (1, 'steady', 'Steady', 'https://example.com/steady', 60, 1, 'operational', ?)",
      [staleIso],
    );

    const origFetch = globalThis.fetch;
    let statusToReturn = 200;
    globalThis.fetch = (async () =>
      new Response("ok", { status: statusToReturn })) as unknown as typeof fetch;

    try {
      const readEpoch = () =>
        (
          sqlite
            .prepare("SELECT value_json FROM site_settings WHERE key = 'cache.epoch'")
            .get() as { value_json: string }
        ).value_json;

      const epochStart = readEpoch();

      // Queued path: unchanged status -> no epoch bump
      await handleScheduled({} as ScheduledController, env, {} as ExecutionContext, PLUGINS);
      expect(queued).toHaveLength(1);
      await handleQueue(
        {
          messages: queued.splice(0).map((body, idx) => ({
            id: `m-${idx}`,
            timestamp: new Date(),
            body,
            attempts: 1,
            ack() {},
            retry() {},
          })),
        } as unknown as MessageBatch<unknown>,
        env,
        {} as ExecutionContext,
        PLUGINS,
      );
      expect(readEpoch()).toBe(epochStart);

      // Queued path: changed status -> epoch bumped
      statusToReturn = 503;
      sqlite.run("UPDATE status_monitors SET last_checked_at = ? WHERE id = 1", [staleIso]);
      await handleScheduled({} as ScheduledController, env, {} as ExecutionContext, PLUGINS);
      expect(queued).toHaveLength(1);
      await handleQueue(
        {
          messages: queued.splice(0).map((body, idx) => ({
            id: `m-${idx}`,
            timestamp: new Date(),
            body,
            attempts: 1,
            ack() {},
            retry() {},
          })),
        } as unknown as MessageBatch<unknown>,
        env,
        {} as ExecutionContext,
        PLUGINS,
      );
      const epochAfterChange = readEpoch();
      expect(Number(epochAfterChange)).toBeGreaterThan(Number(epochStart));

      // Non-queued path via kernel directly
      const kernel = createKernel();
      let cronFn:
        | ((ctx: { db: unknown; env: unknown; execCtx: unknown }) => Promise<void>)
        | undefined;
      let bumpCount = 0;
      kernel.provide("router", { route: () => () => {} });
      kernel.provide("db", { raw: db });
      kernel.provide("settings", {
        bumpCacheEpoch: async () => {
          bumpCount += 1;
        },
      });
      kernel.provide("cron", {
        register: (
          _name: string,
          fn: (ctx: { db: unknown; env: unknown; execCtx: unknown }) => Promise<void>,
        ) => {
          cronFn = fn;
          return () => {};
        },
      });
      const reconciler = new PluginReconciler(kernel);
      reconciler.register({
        id: "monitors",
        defaultEnabled: true,
        load: () => monitorsPlugin,
      });
      await reconciler.reconcile({ monitors: true });

      // Non-due tick: zero fetches & zero bumps
      let fetchCalls = 0;
      globalThis.fetch = (async () => {
        fetchCalls += 1;
        return new Response("fail", { status: 503 });
      }) as unknown as typeof fetch;
      await cronFn!({ db, env, execCtx: {} });
      expect(fetchCalls).toBe(0);
      expect(bumpCount).toBe(0);

      // Due tick, unchanged status (still down): 1 fetch, zero bumps
      sqlite.run("UPDATE status_monitors SET last_checked_at = ? WHERE id = 1", [staleIso]);
      await cronFn!({ db, env, execCtx: {} });
      expect(fetchCalls).toBe(1);
      expect(bumpCount).toBe(0);

      // Due tick, changed status (down -> operational): 1 fetch, 1 bump
      globalThis.fetch = (async () => {
        fetchCalls += 1;
        return new Response("ok", { status: 200 });
      }) as unknown as typeof fetch;
      sqlite.run("UPDATE status_monitors SET last_checked_at = ? WHERE id = 1", [staleIso]);
      await cronFn!({ db, env, execCtx: {} });
      expect(fetchCalls).toBe(2);
      expect(bumpCount).toBe(1);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
