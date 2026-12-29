import { describe, expect, spyOn, test } from "bun:test";
import type { RinD1Database } from "@openrin/contracts";
import { createKernel, PluginReconciler } from "@openrin/plugin-kernel";
import incidentsPlugin from "../../plugins/incidents/src/server.ts";

interface MountedIncidentsHarness {
  emitStatusChanged: (event: Record<string, unknown>) => Promise<void>;
  runInboundAlert: (ctx: {
    db: RinD1Database;
    env: Record<string, unknown>;
    message: {
      from: string;
      to: string;
      headers: Headers;
      raw: ReadableStream<Uint8Array>;
      rawSize: number;
      setReject(reason: string): void;
      forward(rcptTo: string, headers?: Headers): Promise<unknown>;
    };
    execCtx: unknown;
  }) => Promise<void>;
  executeListIncidents: (execCtx: { rawDb: RinD1Database }) => Promise<{ data: unknown }>;
}

function makeFakeEmailMessage(subject = "CRITICAL: API outage") {
  const body = new TextEncoder().encode("Service returned HTTP 503.");
  return {
    from: "alerts@example.com",
    to: "incidents@example.com",
    headers: new Headers({ subject, from: "alerts@example.com" }),
    raw: new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(body);
        controller.close();
      },
    }),
    rawSize: body.byteLength,
    setReject() {},
    async forward() {},
  };
}

function createFailingDb(errFactory: () => Error): RinD1Database {
  return {
    prepare() {
      const stmt = {
        bind() {
          return stmt;
        },
        async first() {
          throw errFactory();
        },
        async all() {
          throw errFactory();
        },
        async raw() {
          throw errFactory();
        },
        async run() {
          throw errFactory();
        },
      };
      return stmt;
    },
    async batch() {
      throw errFactory();
    },
    async exec() {
      throw errFactory();
    },
    async dump() {
      throw errFactory();
    },
  } as unknown as RinD1Database;
}

async function mountIncidentsHarness(opts: {
  rawDb: RinD1Database;
  bumpCacheEpoch?: () => Promise<void>;
}): Promise<MountedIncidentsHarness> {
  const kernel = createKernel();
  let emailHandler: MountedIncidentsHarness["runInboundAlert"] | undefined;
  let listIncidentsTool:
    | ((args: Record<string, unknown>, ctx: { rawDb: RinD1Database }) => Promise<{ data: unknown }>)
    | undefined;

  kernel.provide("router", { route: () => () => {} });
  kernel.provide("db", { raw: opts.rawDb });
  kernel.provide("settings", {
    bumpCacheEpoch: opts.bumpCacheEpoch ?? (async () => 1),
  });
  kernel.provide("email", {
    register: (name: string, fn: MountedIncidentsHarness["runInboundAlert"]) => {
      if (name === "incidents:inbound-alert") emailHandler = fn;
      return () => {};
    },
  });
  kernel.provide("mcp", {
    registerTool: (tool: {
      name: string;
      execute: (
        args: Record<string, unknown>,
        ctx: { rawDb: RinD1Database },
      ) => Promise<{ data: unknown }>;
    }) => {
      if (tool.name === "list_incidents") listIncidentsTool = tool.execute;
      return () => {};
    },
  });

  const reconciler = new PluginReconciler(kernel);
  reconciler.register({
    id: "incidents",
    defaultEnabled: true,
    load: () => incidentsPlugin,
  });
  await reconciler.reconcile({ incidents: true });

  return {
    emitStatusChanged: (event) => kernel.emit.parallel("monitor:status-changed", event),
    runInboundAlert: (ctx) => {
      if (!emailHandler) throw new Error("incidents:inbound-alert not registered");
      return emailHandler(ctx);
    },
    executeListIncidents: (execCtx) => {
      if (!listIncidentsTool) throw new Error("list_incidents tool not registered");
      return listIncidentsTool({}, execCtx);
    },
  };
}

describe("incidents D1 missing-table and read-only/quota guards", () => {
  test("monitor:status-changed skips cleanly on missing table and D1 quota/read-only errors", async () => {
    for (const err of [
      new Error("D1_ERROR: no such table: status_incidents"),
      new Error("D1_ERROR: Your account has exceeded its daily row write limit"),
      new Error("Failed", { cause: new Error("SQLITE_READONLY: readonly database") }),
    ]) {
      const harness = await mountIncidentsHarness({ rawDb: createFailingDb(() => err) });
      const warnSpy = spyOn(console, "warn").mockImplementation(() => {});
      try {
        await expect(
          harness.emitStatusChanged({
            monitorId: 1,
            slug: "api",
            name: "API",
            previousStatus: "operational",
            currentStatus: "down",
            statusCode: 503,
            latencyMs: 120,
            error: "HTTP 503",
            checkedAt: new Date().toISOString(),
          }),
        ).resolves.toBeUndefined();
        expect(warnSpy).toHaveBeenCalledTimes(1);

        await expect(
          harness.emitStatusChanged({
            monitorId: 1,
            slug: "api",
            name: "API",
            previousStatus: "down",
            currentStatus: "operational",
            statusCode: 200,
            latencyMs: 42,
            error: null,
            checkedAt: new Date().toISOString(),
          }),
        ).resolves.toBeUndefined();
        expect(warnSpy).toHaveBeenCalledTimes(2);
      } finally {
        warnSpy.mockRestore();
      }
    }
  });

  test("monitor:status-changed rethrows unexpected DB errors", async () => {
    const harness = await mountIncidentsHarness({
      rawDb: createFailingDb(() => new Error("SQLITE_BUSY: database is locked")),
    });
    await expect(
      harness.emitStatusChanged({
        monitorId: 1,
        slug: "api",
        name: "API",
        previousStatus: "operational",
        currentStatus: "down",
        statusCode: 503,
        latencyMs: 120,
        error: "HTTP 503",
        checkedAt: new Date().toISOString(),
      }),
    ).rejects.toThrow("SQLITE_BUSY: database is locked");
  });

  test("incidents:inbound-alert skips cleanly on missing table and D1 quota/read-only errors", async () => {
    const harness = await mountIncidentsHarness({
      rawDb: createFailingDb(() => new Error("unused")),
    });
    for (const err of [
      new Error("D1_ERROR: no such table: status_incidents"),
      new Error("D1_ERROR: exceeded its daily row write limit"),
      new Error("Wrapped", { cause: new Error("SQLITE_READONLY") }),
    ]) {
      const warnSpy = spyOn(console, "warn").mockImplementation(() => {});
      try {
        await expect(
          harness.runInboundAlert({
            db: createFailingDb(() => err),
            env: {},
            message: makeFakeEmailMessage(),
            execCtx: {},
          }),
        ).resolves.toBeUndefined();
        expect(warnSpy).toHaveBeenCalledTimes(1);
      } finally {
        warnSpy.mockRestore();
      }
    }
  });

  test("incidents:inbound-alert rethrows unexpected DB errors", async () => {
    const harness = await mountIncidentsHarness({
      rawDb: createFailingDb(() => new Error("unused")),
    });
    await expect(
      harness.runInboundAlert({
        db: createFailingDb(() => new Error("Unexpected constraint error")),
        env: {},
        message: makeFakeEmailMessage(),
        execCtx: {},
      }),
    ).rejects.toThrow("Unexpected constraint error");
  });

  test("MCP list_incidents returns empty list on missing table and D1 quota/read-only errors", async () => {
    const harness = await mountIncidentsHarness({
      rawDb: createFailingDb(() => new Error("unused")),
    });

    const missingRes = await harness.executeListIncidents({
      rawDb: createFailingDb(() => new Error("D1_ERROR: no such table: status_incidents")),
    });
    expect(missingRes).toEqual({ data: { items: [] } });

    const warnSpy = spyOn(console, "warn").mockImplementation(() => {});
    try {
      const quotaRes = await harness.executeListIncidents({
        rawDb: createFailingDb(() => new Error("D1_ERROR: exceeded its daily row read limit")),
      });
      expect(quotaRes).toEqual({ data: { items: [] } });
      expect(warnSpy).toHaveBeenCalledTimes(1);
    } finally {
      warnSpy.mockRestore();
    }
  });

  test("MCP list_incidents rethrows unexpected DB errors", async () => {
    const harness = await mountIncidentsHarness({
      rawDb: createFailingDb(() => new Error("unused")),
    });
    await expect(
      harness.executeListIncidents({
        rawDb: createFailingDb(() => new Error("Unexpected syntax error")),
      }),
    ).rejects.toThrow("Unexpected syntax error");
  });
});
