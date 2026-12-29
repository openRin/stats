import { isMissingTableError } from "@openrin/core";
import { chunkArray } from "@openrin/db";
import type { ResourceRuntimeService } from "@openrin/edge-core/resources";
import { defineServerPlugin } from "@openrin/plugin-kernel/server";
import { MONITORS_MIGRATIONS } from "./migrations.ts";
import { isD1ReadOnlyOrQuotaError, runQueueTaskWithD1QuotaAck } from "./server/d1-errors.ts";
import { MONITOR_NOTIFICATION_EVENTS } from "./server/events.ts";
import { executeMonitorProbe, type MonitorRow, type ProbeOutcome } from "./server/probe.ts";
import { listPublicMonitors } from "./server/repository.ts";
import { createMonitorResourceSpec } from "./server/resource.ts";
import { createPublicMonitorRoutes } from "./server/routes-public.ts";

export { isD1ReadOnlyOrQuotaError, MONITORS_MIGRATIONS };

export function isMonitorDue(
  monitor: Pick<MonitorRow, "interval_sec" | "last_checked_at">,
  nowMs = Date.now(),
): boolean {
  if (!monitor.last_checked_at) return true;
  const lastCheckedMs = Date.parse(monitor.last_checked_at);
  if (!Number.isFinite(lastCheckedMs)) return true;
  const rawInterval = Number(monitor.interval_sec);
  const intervalSec =
    Number.isFinite(rawInterval) && rawInterval > 0 ? Math.max(60, rawInterval) : 60;
  return nowMs - lastCheckedMs >= intervalSec * 1000;
}

export interface MonitorsServiceApi {
  probeMonitor(idOrSlug: string | number): Promise<ProbeOutcome | null>;
}

declare module "@openrin/plugin-kernel" {
  interface Services {
    monitors: MonitorsServiceApi;
  }
}

export const monitorsServerPlugin = defineServerPlugin({
  id: "monitors",
  name: "Service Monitors",
  description: "Edge uptime monitors, Cron + Queue HTTP probes, and status transition events",
  defaultEnabled: true,
  ownedTables: ["status_monitors", "status_checks"],
  migrations: MONITORS_MIGRATIONS,
  inject: {
    required: ["router", "db", "settings"],
    optional: ["cron", "queue", "mcp", "resources", "notifier"],
  },
  apply(ctx) {
    const router = ctx.require("router");
    const dbSvc = ctx.require("db");
    const settingsSvc = ctx.require("settings");

    const emitStatusChange = async (outcome: ProbeOutcome, url?: string) => {
      if (!outcome.changed) return;
      await ctx.emit.parallel("monitor:status-changed", outcome);
      const notifier = ctx.service("notifier");
      if (!notifier) return;
      if (outcome.currentStatus === "down") {
        await notifier.notify("monitor.down", {
          title: outcome.name,
          summary:
            outcome.error || `HTTP ${outcome.statusCode ?? "timeout"} (${outcome.latencyMs} ms)`,
          url: url ?? "",
          monitorSlug: outcome.slug,
          statusCode: outcome.statusCode,
          latencyMs: outcome.latencyMs,
          error: outcome.error,
        });
      } else if (outcome.previousStatus === "down" && outcome.currentStatus === "operational") {
        await notifier.notify("monitor.recovered", {
          title: outcome.name,
          summary: `HTTP ${outcome.statusCode ?? 200} (${outcome.latencyMs} ms)`,
          url: url ?? "",
          monitorSlug: outcome.slug,
          statusCode: outcome.statusCode,
          latencyMs: outcome.latencyMs,
        });
      }
    };

    const probeByIdOrSlug = async (
      idOrSlug: string | number,
      targetDb = dbSvc.raw,
    ): Promise<ProbeOutcome | null> => {
      const key = String(idOrSlug).trim();
      if (!key) return null;
      const isNumeric = /^\d+$/.test(key);
      const row = await targetDb
        .prepare(
          isNumeric
            ? "SELECT * FROM status_monitors WHERE id = ? LIMIT 1"
            : "SELECT * FROM status_monitors WHERE slug = ? LIMIT 1",
        )
        .bind(isNumeric ? Number(key) : key)
        .first<MonitorRow>();
      if (!row) return null;
      const outcome = await executeMonitorProbe(targetDb, row);
      if (outcome.changed) {
        await settingsSvc.bumpCacheEpoch();
        await emitStatusChange(outcome, row.url);
      }
      return outcome;
    };

    const enqueueProbeBatch = async (ids: readonly string[]): Promise<boolean> => {
      const queue = ctx.service("queue");
      if (!queue) return false;
      const tasks = chunkArray(ids, 10).map((chunk) => ({
        type: "monitors:probe-batch",
        data: { ids: chunk },
      }));
      if (tasks.length === 0) return true;
      try {
        // ResourceActionSpec.handler in @openrin/edge-core only provides { ids, db };
        // @openrin/server resolves state.env when env is empty.
        await queue.enqueueBatch({}, undefined, tasks);
        return true;
      } catch (err) {
        if (err instanceof Error && err.message === "queue.notConfigured") {
          return false;
        }
        throw err;
      }
    };

    ctx.provide("monitors", { probeMonitor: probeByIdOrSlug });
    ctx.onDispose(router.route("/v1/monitors", createPublicMonitorRoutes()));

    ctx.inject(["notifier"], (nCtx) => {
      const notifier = nCtx.require("notifier");
      if (!notifier.registerEvent) return;
      for (const event of MONITOR_NOTIFICATION_EVENTS) {
        nCtx.onDispose(notifier.registerEvent(event));
      }
    });

    ctx.inject(["cron"], (cCtx) => {
      const cron = cCtx.require("cron");
      const queue = ctx.service("queue");
      cCtx.onDispose(
        cron.register("monitors:schedule", async ({ db, env, execCtx }) => {
          const nowMs = Date.now();
          let monitors: MonitorRow[];
          try {
            const res = await db
              .prepare("SELECT * FROM status_monitors WHERE enabled = 1 ORDER BY id ASC")
              .all<MonitorRow>();
            monitors = res.results ?? [];
          } catch (err) {
            if (isMissingTableError(err)) return;
            if (isD1ReadOnlyOrQuotaError(err)) {
              console.warn(
                "[monitors:schedule] Skipping cron tick due to D1 read-only/quota:",
                err,
              );
              return;
            }
            throw err;
          }
          for (const monitor of monitors) {
            if (!isMonitorDue(monitor, nowMs)) continue;
            try {
              if (queue) {
                await queue.enqueue(env, execCtx, {
                  type: "monitors:probe",
                  data: { monitorId: monitor.id },
                });
              } else {
                const outcome = await executeMonitorProbe(db, monitor);
                if (outcome.changed) {
                  await settingsSvc.bumpCacheEpoch();
                  await emitStatusChange(outcome, monitor.url);
                }
              }
            } catch (err) {
              if (isD1ReadOnlyOrQuotaError(err)) {
                console.warn(
                  "[monitors:schedule] Stopping cron tick due to D1 read-only/quota:",
                  err,
                );
                return;
              }
              throw err;
            }
          }
        }),
      );
    });

    ctx.inject(["queue"], (qCtx) => {
      const queue = qCtx.require("queue");
      qCtx.onDispose(
        queue.register("monitors:probe", (data, taskCtx) =>
          runQueueTaskWithD1QuotaAck("monitors:probe", async () => {
            const monitorId = Number(data.monitorId);
            if (!Number.isInteger(monitorId) || monitorId <= 0) return;
            const row = await taskCtx.db
              .prepare("SELECT * FROM status_monitors WHERE id = ? LIMIT 1")
              .bind(monitorId)
              .first<MonitorRow>();
            if (!row?.enabled) return;
            const outcome = await executeMonitorProbe(taskCtx.db, row);
            if (outcome.changed) {
              await settingsSvc.bumpCacheEpoch();
              await emitStatusChange(outcome, row.url);
            }
          }),
        ),
      );
      qCtx.onDispose(
        queue.register("monitors:probe-batch", (data, taskCtx) =>
          runQueueTaskWithD1QuotaAck("monitors:probe-batch", async () => {
            const rawIds = Array.isArray(data.ids) ? data.ids : [];
            const ids = [...new Set(rawIds.map((id) => String(id).trim()).filter(Boolean))].slice(
              0,
              10,
            );
            for (const id of ids) {
              await probeByIdOrSlug(id, taskCtx.db);
            }
          }),
        ),
      );
    });

    ctx.inject(["resources"], (resCtx) => {
      const resources = resCtx.require("resources") as ResourceRuntimeService;
      resCtx.onDispose(
        resources.register(
          "monitors",
          createMonitorResourceSpec({
            rawDb: dbSvc.raw,
            settingsSvc,
            probeByIdOrSlug,
            enqueueProbeBatch,
          }),
        ),
      );
    });

    ctx.inject(["mcp"], (mcpCtx) => {
      const mcp = mcpCtx.require("mcp");
      mcpCtx.onDispose(
        mcp.registerTool({
          name: "list_monitors",
          description: "List configured uptime monitors and their latest status and latency.",
          inputSchema: { type: "object", properties: {} },
          mutating: false,
          async execute(_args, execCtx) {
            const items = await listPublicMonitors(execCtx.rawDb);
            return { data: { items } };
          },
        }),
      );
      mcpCtx.onDispose(
        mcp.registerTool({
          name: "probe_monitor",
          description: "Run an immediate HTTP availability probe for a monitor by id or slug.",
          inputSchema: {
            type: "object",
            properties: {
              target: { type: "string", description: "Monitor numeric ID or slug" },
            },
            required: ["target"],
          },
          mutating: true,
          anyPermissions: ["site:manage"],
          async execute(args) {
            const target = String(args.target ?? "").trim();
            const outcome = await probeByIdOrSlug(target);
            if (!outcome) {
              return { data: { error: `Monitor "${target}" not found` }, isError: true };
            }
            return { data: outcome, mutated: true };
          },
        }),
      );
    });
  },
});

export default monitorsServerPlugin;
