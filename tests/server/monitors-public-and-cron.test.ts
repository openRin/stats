import { Database } from "bun:sqlite";
import { describe, expect, spyOn, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { RinD1Database } from "@openrin/contracts";
import { applyPendingMigrations } from "@openrin/db/migrations";
import { createKernel, PluginReconciler } from "@openrin/plugin-kernel";
import { createApiApp, type RinEnv } from "@openrin/server";
import { listPublicMonitors } from "../../plugins/monitors/src/server/repository.ts";
import monitorsPlugin, {
  isD1ReadOnlyOrQuotaError,
  MONITORS_MIGRATIONS,
} from "../../plugins/monitors/src/server.ts";
import { createSqliteD1Mock } from "./d1-mock.ts";
import { TEST_BUILTIN_PLUGINS } from "./test-plugins.ts";

async function createMonitorsTestDb() {
  const sqlite = new Database(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON;");
  sqlite.exec(
    readFileSync(
      resolve(import.meta.dir, "../../node_modules/@openrin/db/migrations/0000_kernel.sql"),
      "utf8",
    ),
  );
  const now = new Date().toISOString();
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
  ]);
  return { sqlite, db, now };
}

async function mountCronHandler(opts: { db: unknown; bumpCacheEpoch?: () => Promise<void> }) {
  const kernel = createKernel();
  let cronFn: ((ctx: { db: unknown; env: unknown; execCtx: unknown }) => Promise<void>) | undefined;
  kernel.provide("router", { route: () => () => {} });
  kernel.provide("db", { raw: opts.db });
  kernel.provide("settings", {
    bumpCacheEpoch: opts.bumpCacheEpoch ?? (async () => {}),
  });
  kernel.provide("cron", {
    register: (
      name: string,
      fn: (ctx: { db: unknown; env: unknown; execCtx: unknown }) => Promise<void>,
    ) => {
      if (name === "monitors:schedule") cronFn = fn;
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
  return cronFn!;
}

describe("GET /v1/monitors public projection", () => {
  test("returns only public-safe fields and omits internal config and error details", async () => {
    const { sqlite, db, now } = await createMonitorsTestDb();
    sqlite.run(
      `INSERT INTO status_monitors (
        id, slug, name, url, method, expected_status, timeout_ms, interval_sec,
        group_name, enabled, status, last_latency_ms, last_status_code, last_error, last_checked_at
      ) VALUES (
        1, 'core-api', 'Core API', 'https://internal.example.com/health?token=secret123',
        'HEAD', 204, 7500, 120, 'Production', 1, 'down', 420, 503,
        'ECONNREFUSED 10.0.0.5:8443', ?
      )`,
      [now],
    );
    sqlite.run(
      "INSERT INTO status_checks (monitor_id, status, status_code, latency_ms, error, checked_at) VALUES (1, 'down', 503, 420, 'secret stack trace', ?)",
      [now],
    );

    const env: RinEnv = { DB: db, JWT_SECRET: "monitors-projection-test-secret-32" };
    const app = createApiApp({ plugins: TEST_BUILTIN_PLUGINS });
    const res = await app.request("/v1/monitors", {}, env);
    expect(res.status).toBe(200);

    const rawText = await res.text();
    expect(rawText).not.toContain("internal.example.com");
    expect(rawText).not.toContain("token=secret123");
    expect(rawText).not.toContain("ECONNREFUSED");
    expect(rawText).not.toContain("secret stack trace");

    const body = JSON.parse(rawText) as { items: Array<Record<string, unknown>> };
    expect(body.items).toHaveLength(1);
    const item = body.items[0]!;

    expect(Object.keys(item).sort()).toEqual([
      "group_name",
      "id",
      "last_checked_at",
      "last_latency_ms",
      "last_status_code",
      "name",
      "recentChecks",
      "slug",
      "status",
      "uptimePct",
    ]);

    for (const privateField of [
      "url",
      "method",
      "expected_status",
      "timeout_ms",
      "interval_sec",
      "last_error",
      "enabled",
    ]) {
      expect(privateField in item).toBe(false);
    }

    expect(item.id).toBe(1);
    expect(item.slug).toBe("core-api");
    expect(item.name).toBe("Core API");
    expect(item.group_name).toBe("Production");
    expect(item.status).toBe("down");
    expect(item.last_latency_ms).toBe(420);
    expect(item.last_status_code).toBe(503);
    expect(item.last_checked_at).toBe(now);
    expect(item.uptimePct).toBe(0);
    expect(item.recentChecks).toEqual([{ status: "down", latencyMs: 420, checkedAt: now }]);
  });

  test("listPublicMonitors explicitly projects fields even if DB returns extra columns", async () => {
    const fakeDb = {
      prepare(sql: string) {
        return {
          all: async () => {
            if (sql.includes("FROM status_monitors")) {
              return {
                results: [
                  {
                    id: 7,
                    slug: "edge",
                    name: "Edge",
                    group_name: "Core",
                    status: "operational",
                    last_latency_ms: 12,
                    last_status_code: 200,
                    last_checked_at: "2026-06-01T00:00:00.000Z",
                    url: "https://secret.example.com",
                    method: "POST",
                    expected_status: 201,
                    timeout_ms: 9000,
                    interval_sec: 300,
                    last_error: "secret internal error",
                  },
                ],
              };
            }
            return { results: [] };
          },
        };
      },
    } as unknown as RinD1Database;

    const items = await listPublicMonitors(fakeDb);
    expect(items).toHaveLength(1);
    const item = items[0] as Record<string, unknown>;
    expect("url" in item).toBe(false);
    expect("method" in item).toBe(false);
    expect("expected_status" in item).toBe(false);
    expect("timeout_ms" in item).toBe(false);
    expect("interval_sec" in item).toBe(false);
    expect("last_error" in item).toBe(false);
  });

  test("listPublicMonitors returns empty array when table is missing", async () => {
    const missingDb = {
      prepare() {
        return {
          all: async () => {
            throw new Error("D1_ERROR: no such table: status_monitors");
          },
        };
      },
    } as unknown as RinD1Database;

    expect(await listPublicMonitors(missingDb)).toEqual([]);
  });
});

describe("monitors:schedule cron resilience", () => {
  test("isD1ReadOnlyOrQuotaError matches direct and .cause-wrapped D1 read-only/quota errors only", () => {
    expect(isD1ReadOnlyOrQuotaError(new Error("attempt to write a readonly database"))).toBe(true);
    expect(isD1ReadOnlyOrQuotaError(new Error("SQLITE_READONLY"))).toBe(true);
    expect(
      isD1ReadOnlyOrQuotaError(
        new Error("D1_ERROR: Your account has exceeded its daily row write limit"),
      ),
    ).toBe(true);
    expect(isD1ReadOnlyOrQuotaError(new Error("D1 quota exceeded"))).toBe(true);
    expect(isD1ReadOnlyOrQuotaError(new Error("database or disk is full"))).toBe(true);
    expect(isD1ReadOnlyOrQuotaError(new Error("SQLITE_FULL"))).toBe(true);

    // .cause chains (single-level, multi-level, string cause, plain object cause)
    expect(
      isD1ReadOnlyOrQuotaError(
        new Error("D1 query failed", { cause: new Error("SQLITE_READONLY") }),
      ),
    ).toBe(true);
    expect(
      isD1ReadOnlyOrQuotaError(
        new Error("Outer wrapper", {
          cause: new Error("Middle wrapper", {
            cause: new Error("D1_ERROR: Your account has exceeded its daily row write limit"),
          }),
        }),
      ),
    ).toBe(true);
    expect(
      isD1ReadOnlyOrQuotaError(
        new Error("Query failed", { cause: "attempt to write a readonly database" }),
      ),
    ).toBe(true);
    expect(
      isD1ReadOnlyOrQuotaError({
        message: "Wrapped failure",
        cause: { message: "D1_ERROR: row write quota exceeded" },
      }),
    ).toBe(true);

    // Circular .cause must terminate safely
    const circular: Error & { cause?: unknown } = new Error("Transient failure");
    circular.cause = circular;
    expect(isD1ReadOnlyOrQuotaError(circular)).toBe(false);

    // Null/undefined and unrelated/transient errors must not match
    expect(isD1ReadOnlyOrQuotaError(null)).toBe(false);
    expect(isD1ReadOnlyOrQuotaError(undefined)).toBe(false);
    expect(isD1ReadOnlyOrQuotaError(new Error("no such table: status_monitors"))).toBe(false);
    expect(isD1ReadOnlyOrQuotaError(new Error("Unexpected syntax error near SELECT"))).toBe(false);
    expect(
      isD1ReadOnlyOrQuotaError(new Error("TypeError: Cannot read properties of undefined")),
    ).toBe(false);
    expect(
      isD1ReadOnlyOrQuotaError(
        new Error("D1 query failed", { cause: new Error("SQLITE_BUSY: database is locked") }),
      ),
    ).toBe(false);
  });

  test("returns quietly when status_monitors table is missing", async () => {
    const missingDb = {
      prepare() {
        return {
          all: async () => {
            throw new Error("D1_ERROR: no such table: status_monitors");
          },
        };
      },
    };
    const cronFn = await mountCronHandler({ db: missingDb });
    await expect(cronFn({ db: missingDb, env: {}, execCtx: {} })).resolves.toBeUndefined();
  });

  test("warns and returns quietly on D1 quota error during initial query", async () => {
    const quotaDb = {
      prepare() {
        return {
          all: async () => {
            throw new Error("D1_ERROR: exceeded its daily row read limit");
          },
        };
      },
    };
    const warnSpy = spyOn(console, "warn").mockImplementation(() => {});
    try {
      const cronFn = await mountCronHandler({ db: quotaDb });
      await expect(cronFn({ db: quotaDb, env: {}, execCtx: {} })).resolves.toBeUndefined();
      expect(warnSpy).toHaveBeenCalledTimes(1);
    } finally {
      warnSpy.mockRestore();
    }
  });

  test("rethrows unexpected non-quota errors on initial query", async () => {
    const brokenDb = {
      prepare() {
        return {
          all: async () => {
            throw new Error("Unexpected internal failure");
          },
        };
      },
    };
    const cronFn = await mountCronHandler({ db: brokenDb });
    await expect(cronFn({ db: brokenDb, env: {}, execCtx: {} })).rejects.toThrow(
      "Unexpected internal failure",
    );
  });

  test("warns and stops remaining probes on D1 read-only/quota error during probe write", async () => {
    const { sqlite, db } = await createMonitorsTestDb();
    sqlite.run(
      "INSERT INTO status_monitors (id, slug, name, url, interval_sec, enabled, status, last_checked_at) VALUES (1, 'one', 'One', 'https://example.com/1', 60, 1, 'operational', NULL), (2, 'two', 'Two', 'https://example.com/2', 60, 1, 'operational', NULL)",
    );

    const readOnlyDb = {
      prepare: db.prepare.bind(db),
      batch: async () => {
        throw new Error("D1_ERROR: attempt to write a readonly database");
      },
    };

    const origFetch = globalThis.fetch;
    let fetchCalls = 0;
    globalThis.fetch = (async () => {
      fetchCalls += 1;
      return new Response("ok", { status: 200 });
    }) as unknown as typeof fetch;

    const warnSpy = spyOn(console, "warn").mockImplementation(() => {});
    try {
      const cronFn = await mountCronHandler({ db: readOnlyDb });
      await expect(cronFn({ db: readOnlyDb, env: {}, execCtx: {} })).resolves.toBeUndefined();
      expect(fetchCalls).toBe(1);
      expect(warnSpy).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.fetch = origFetch;
      warnSpy.mockRestore();
    }
  });

  test("warns and returns quietly on D1 quota error during bumpCacheEpoch", async () => {
    const { sqlite, db } = await createMonitorsTestDb();
    sqlite.run(
      "INSERT INTO status_monitors (id, slug, name, url, interval_sec, enabled, status, last_checked_at) VALUES (1, 'flip', 'Flip', 'https://example.com/flip', 60, 1, 'operational', NULL)",
    );

    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response("fail", { status: 503 })) as unknown as typeof fetch;

    const warnSpy = spyOn(console, "warn").mockImplementation(() => {});
    try {
      const cronFn = await mountCronHandler({
        db,
        bumpCacheEpoch: async () => {
          throw new Error("D1_ERROR: row write quota exceeded");
        },
      });
      await expect(cronFn({ db, env: {}, execCtx: {} })).resolves.toBeUndefined();
      expect(warnSpy).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.fetch = origFetch;
      warnSpy.mockRestore();
    }
  });
});
