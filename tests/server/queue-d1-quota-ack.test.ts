import { Database } from "bun:sqlite";
import { describe, expect, spyOn, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { RinD1Database } from "@openrin/contracts";
import { applyPendingMigrations } from "@openrin/db/migrations";
import { defineServerPlugin } from "@openrin/plugin-kernel/server";
import type { RegisteredServerPluginEntry, RinEnv } from "@openrin/server";
import { handleQueue } from "@openrin/server/runtime";
import incidentsPlugin, { INCIDENTS_MIGRATIONS } from "../../plugins/incidents/src/server.ts";
import monitorsPlugin, { MONITORS_MIGRATIONS } from "../../plugins/monitors/src/server.ts";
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

type FaultMode = "none" | "direct-quota" | "cause-quota" | "cause-readonly" | "non-quota";

function makeFaultError(mode: Exclude<FaultMode, "none">): Error {
  switch (mode) {
    case "direct-quota":
      return new Error("D1_ERROR: Your account has exceeded its daily row write limit");
    case "cause-quota":
      return new Error("D1 batch failed", {
        cause: new Error("D1_ERROR: exceeded its daily row write limit"),
      });
    case "cause-readonly":
      return new Error("Failed to execute statement", {
        cause: new Error("SQLITE_READONLY: attempt to write a readonly database"),
      });
    case "non-quota":
      return new Error("D1 query failed", {
        cause: new Error("SQLITE_BUSY: database is locked"),
      });
  }
}

async function setupQueueFaultEnv(opts: {
  faultOn: "batch" | "incident-write" | "cache-epoch-write";
  mode: FaultMode;
}) {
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

  const baseDb = createSqliteD1Mock(sqlite);
  await applyPendingMigrations(baseDb, [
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

  const faultyDb: RinD1Database = {
    prepare(sql: string) {
      const stmt = baseDb.prepare(sql);
      const isIncidentWrite =
        opts.faultOn === "incident-write" &&
        /status_incidents|status_incident_updates/i.test(sql) &&
        /^\s*(INSERT|UPDATE|DELETE)/i.test(sql);
      const isEpochWrite =
        opts.faultOn === "cache-epoch-write" &&
        /site_settings/i.test(sql) &&
        /^\s*(INSERT|UPDATE|REPLACE)/i.test(sql);

      if (!isIncidentWrite && !isEpochWrite) {
        return stmt;
      }

      const fail = () => {
        if (opts.mode !== "none") {
          throw makeFaultError(opts.mode);
        }
      };

      return {
        bind(...values: unknown[]) {
          stmt.bind(...values);
          return this;
        },
        async first<T = unknown>(colName?: string) {
          fail();
          return stmt.first<T>(colName);
        },
        async all<T = Record<string, unknown>>() {
          fail();
          return stmt.all<T>();
        },
        async raw<T = unknown[]>() {
          fail();
          return stmt.raw<T>();
        },
        async run() {
          fail();
          return stmt.run();
        },
      } as ReturnType<RinD1Database["prepare"]>;
    },
    async batch(statements) {
      if (opts.faultOn === "batch" && opts.mode !== "none") {
        throw makeFaultError(opts.mode);
      }
      return baseDb.batch(statements);
    },
    async exec(sql: string) {
      return baseDb.exec(sql);
    },
    async dump() {
      return baseDb.dump();
    },
  };

  const env: RinEnv = {
    DB: faultyDb,
    JWT_SECRET: "queue-d1-quota-test-secret-key-32",
  };

  return { sqlite, env, now };
}

async function dispatchSingleQueueMessage(
  env: RinEnv,
  body: { type: string; data: Record<string, unknown> },
) {
  let acked = 0;
  let retried = 0;
  await handleQueue(
    {
      messages: [
        {
          body,
          attempts: 1,
          ack() {
            acked += 1;
          },
          retry() {
            retried += 1;
          },
        },
      ],
    } as unknown as MessageBatch<unknown>,
    env,
    {} as ExecutionContext,
    PLUGINS,
  );
  return { acked, retried };
}

describe("Queue D1 read-only/quota ack guard", () => {
  test("monitors:probe acks cleanly on direct and .cause-wrapped D1 quota errors", async () => {
    for (const mode of ["direct-quota", "cause-quota", "cause-readonly"] as const) {
      const { sqlite, env } = await setupQueueFaultEnv({ faultOn: "batch", mode });
      sqlite.run(
        "INSERT INTO status_monitors (id, slug, name, url, interval_sec, enabled, status) VALUES (1, 'api', 'API', 'https://example.com/health', 60, 1, 'operational')",
      );

      const origFetch = globalThis.fetch;
      globalThis.fetch = (async () =>
        new Response("ok", { status: 200 })) as unknown as typeof fetch;
      const warnSpy = spyOn(console, "warn").mockImplementation(() => {});
      try {
        const res = await dispatchSingleQueueMessage(env, {
          type: "monitors:probe",
          data: { monitorId: 1 },
        });
        expect(res).toEqual({ acked: 1, retried: 0 });
        expect(warnSpy).toHaveBeenCalledTimes(1);
      } finally {
        globalThis.fetch = origFetch;
        warnSpy.mockRestore();
      }
    }
  });

  test("monitors:probe acks cleanly when .cause-wrapped D1 quota error occurs during bumpCacheEpoch", async () => {
    const { sqlite, env } = await setupQueueFaultEnv({
      faultOn: "cache-epoch-write",
      mode: "cause-quota",
    });
    sqlite.run(
      "INSERT INTO status_monitors (id, slug, name, url, interval_sec, enabled, status) VALUES (1, 'api', 'API', 'https://example.com/health', 60, 1, 'operational')",
    );

    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response("down", { status: 503 })) as unknown as typeof fetch;
    const warnSpy = spyOn(console, "warn").mockImplementation(() => {});
    try {
      const res = await dispatchSingleQueueMessage(env, {
        type: "monitors:probe",
        data: { monitorId: 1 },
      });
      expect(res).toEqual({ acked: 1, retried: 0 });
      expect(warnSpy).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.fetch = origFetch;
      warnSpy.mockRestore();
    }
  });

  test("monitors:probe retries on non-quota DB errors", async () => {
    const { sqlite, env } = await setupQueueFaultEnv({
      faultOn: "batch",
      mode: "non-quota",
    });
    sqlite.run(
      "INSERT INTO status_monitors (id, slug, name, url, interval_sec, enabled, status) VALUES (1, 'api', 'API', 'https://example.com/health', 60, 1, 'operational')",
    );

    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response("ok", { status: 200 })) as unknown as typeof fetch;
    const errSpy = spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await dispatchSingleQueueMessage(env, {
        type: "monitors:probe",
        data: { monitorId: 1 },
      });
      expect(res).toEqual({ acked: 0, retried: 1 });
      expect(errSpy).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.fetch = origFetch;
      errSpy.mockRestore();
    }
  });

  test("monitors:probe-batch stops on D1 quota error and acks cleanly without retrying", async () => {
    const { sqlite, env } = await setupQueueFaultEnv({
      faultOn: "batch",
      mode: "cause-quota",
    });
    sqlite.run(
      "INSERT INTO status_monitors (id, slug, name, url, interval_sec, enabled, status) VALUES (1, 'one', 'One', 'https://example.com/1', 60, 1, 'operational'), (2, 'two', 'Two', 'https://example.com/2', 60, 1, 'operational')",
    );

    const origFetch = globalThis.fetch;
    let fetchCalls = 0;
    globalThis.fetch = (async () => {
      fetchCalls += 1;
      return new Response("ok", { status: 200 });
    }) as unknown as typeof fetch;
    const warnSpy = spyOn(console, "warn").mockImplementation(() => {});
    try {
      const res = await dispatchSingleQueueMessage(env, {
        type: "monitors:probe-batch",
        data: { ids: ["1", "2"] },
      });
      expect(res).toEqual({ acked: 1, retried: 0 });
      expect(fetchCalls).toBe(1);
      expect(warnSpy).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.fetch = origFetch;
      warnSpy.mockRestore();
    }
  });

  test("monitors:probe-batch retries on non-quota DB errors", async () => {
    const { sqlite, env } = await setupQueueFaultEnv({
      faultOn: "batch",
      mode: "non-quota",
    });
    sqlite.run(
      "INSERT INTO status_monitors (id, slug, name, url, interval_sec, enabled, status) VALUES (1, 'one', 'One', 'https://example.com/1', 60, 1, 'operational')",
    );

    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response("ok", { status: 200 })) as unknown as typeof fetch;
    const errSpy = spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await dispatchSingleQueueMessage(env, {
        type: "monitors:probe-batch",
        data: { ids: ["1"] },
      });
      expect(res).toEqual({ acked: 0, retried: 1 });
      expect(errSpy).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.fetch = origFetch;
      errSpy.mockRestore();
    }
  });

  test("incidents:resolve-batch acks cleanly on direct and .cause-wrapped D1 quota errors", async () => {
    for (const [faultOn, mode] of [
      ["incident-write", "direct-quota"],
      ["incident-write", "cause-readonly"],
      ["cache-epoch-write", "cause-quota"],
    ] as const) {
      const { sqlite, env, now } = await setupQueueFaultEnv({ faultOn, mode });
      sqlite.run(
        "INSERT INTO status_incidents (id, title, status, severity, source, summary, started_at, created_at, updated_at) VALUES (1, 'Outage 1', 'investigating', 'minor', 'manual', 's', ?, ?, ?), (2, 'Outage 2', 'investigating', 'minor', 'manual', 's', ?, ?, ?)",
        [now, now, now, now, now, now],
      );

      const warnSpy = spyOn(console, "warn").mockImplementation(() => {});
      try {
        const res = await dispatchSingleQueueMessage(env, {
          type: "incidents:resolve-batch",
          data: { ids: ["1", "2"] },
        });
        expect(res).toEqual({ acked: 1, retried: 0 });
        expect(warnSpy).toHaveBeenCalledTimes(1);
      } finally {
        warnSpy.mockRestore();
      }
    }
  });

  test("incidents:resolve-batch retries on non-quota DB errors", async () => {
    const { sqlite, env, now } = await setupQueueFaultEnv({
      faultOn: "incident-write",
      mode: "non-quota",
    });
    sqlite.run(
      "INSERT INTO status_incidents (id, title, status, severity, source, summary, started_at, created_at, updated_at) VALUES (1, 'Outage 1', 'investigating', 'minor', 'manual', 's', ?, ?, ?)",
      [now, now, now],
    );

    const errSpy = spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await dispatchSingleQueueMessage(env, {
        type: "incidents:resolve-batch",
        data: { ids: ["1"] },
      });
      expect(res).toEqual({ acked: 0, retried: 1 });
      expect(errSpy).toHaveBeenCalledTimes(1);
    } finally {
      errSpy.mockRestore();
    }
  });
});
