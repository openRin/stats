import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { applyPendingMigrations } from "@openrin/db/migrations";
import authPlugin from "@openrin/plugin-auth/server";
import { defineServerPlugin } from "@openrin/plugin-kernel/server";
import { createApiApp, type RegisteredServerPluginEntry, type RinEnv } from "@openrin/server";
import { hashPassword } from "@openrin/server/crypto";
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

async function setupStatsBatchEnv() {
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
  let sendBatchCalls = 0;
  const env: RinEnv = {
    DB: db,
    JWT_SECRET: "stats-batch-test-secret-key-32-chars",
    TASK_QUEUE: {
      async send(body: unknown) {
        queued.push(body as { type: string; data: Record<string, unknown> });
      },
      async sendBatch(batch: Array<{ body: unknown }>) {
        sendBatchCalls += 1;
        for (const item of batch) {
          queued.push(item.body as { type: string; data: Record<string, unknown> });
        }
      },
    } as unknown as Queue,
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
  return { sqlite, app, env, queued, getSendBatchCalls: () => sendBatchCalls, accessToken, now };
}

describe("Stats batch action protection & queue offload", () => {
  test("monitors probe-now rejects >200 unique ids and offloads up to 200 to monitors:probe-batch", async () => {
    const { app, env, queued, getSendBatchCalls, accessToken } = await setupStatsBatchEnv();
    const overLimitIds = Array.from({ length: 201 }, (_, i) => String(i + 1));
    const overRes = await app.request(
      "/v1/admin/resources/monitors/targets/actions/probe-now",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ ids: overLimitIds }),
      },
      env,
    );
    expect(overRes.status).toBe(400);
    expect(queued.length).toBe(0);

    const ids = Array.from({ length: 200 }, (_, i) => String(i + 1));
    const res = await app.request(
      "/v1/admin/resources/monitors/targets/actions/probe-now",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ ids: [...ids, "1", "2"] }),
      },
      env,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; updated: number; message?: string };
    expect(body.ok).toBe(true);
    expect(body.updated).toBe(0);
    expect(body.message).toContain("Queued 200");
    expect(getSendBatchCalls()).toBe(1);
    expect(queued.length).toBe(20);
    expect(queued.every((m) => m.type === "monitors:probe-batch")).toBe(true);
    expect((queued[0]!.data.ids as string[]).length).toBe(10);
  });

  test("incidents resolve offloads >20 ids to incidents:resolve-batch and drains cleanly", async () => {
    const { sqlite, app, env, queued, getSendBatchCalls, accessToken, now } =
      await setupStatsBatchEnv();
    const ids: string[] = [];
    for (let i = 1; i <= 25; i++) {
      ids.push(String(i));
      sqlite.run(
        "INSERT INTO status_incidents (id, title, status, severity, source, summary, started_at, created_at, updated_at) VALUES (?, ?, 'investigating', 'minor', 'manual', 's', ?, ?, ?)",
        [i, `Incident ${i}`, now, now, now],
      );
    }

    const res = await app.request(
      "/v1/admin/resources/incidents/events/actions/resolve",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ ids }),
      },
      env,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; updated: number; message?: string };
    expect(body.ok).toBe(true);
    expect(body.message).toContain("Queued 25");
    expect(getSendBatchCalls()).toBe(1);
    expect(queued.length).toBe(2);
    expect(queued[0]!.type).toBe("incidents:resolve-batch");
    expect((queued[0]!.data.ids as string[]).length).toBe(20);
    expect((queued[1]!.data.ids as string[]).length).toBe(5);

    await handleQueue(
      {
        messages: queued.map((msg) => ({
          body: msg,
          attempts: 1,
          ack() {},
          retry() {},
        })),
      } as unknown as MessageBatch<unknown>,
      env,
      {} as ExecutionContext,
      PLUGINS,
    );

    const remaining = sqlite
      .prepare("SELECT COUNT(*) AS cnt FROM status_incidents WHERE status != 'resolved'")
      .get();
    expect(remaining).toEqual({ cnt: 0 });
  });

  test("incidents resolve falls back to inline execution when TASK_QUEUE is not configured", async () => {
    const { sqlite, app, env, accessToken, now } = await setupStatsBatchEnv();
    const envWithoutQueue: RinEnv = { DB: env.DB, JWT_SECRET: env.JWT_SECRET };
    const ids: string[] = [];
    for (let i = 1; i <= 21; i++) {
      ids.push(String(i));
      sqlite.run(
        "INSERT INTO status_incidents (id, title, status, severity, source, summary, started_at, created_at, updated_at) VALUES (?, ?, 'investigating', 'minor', 'manual', 's', ?, ?, ?)",
        [i, `Incident ${i}`, now, now, now],
      );
    }

    const res = await app.request(
      "/v1/admin/resources/incidents/events/actions/resolve",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ ids }),
      },
      envWithoutQueue,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; updated: number; message?: string };
    expect(body.ok).toBe(true);
    expect(body.updated).toBe(21);
    expect(body.message).toBeUndefined();
    const remaining = sqlite
      .prepare("SELECT COUNT(*) AS cnt FROM status_incidents WHERE status != 'resolved'")
      .get();
    expect(remaining).toEqual({ cnt: 0 });
  });
});
