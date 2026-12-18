import type { ResourceRuntimeService } from "@openrin/edge-core/resources";
import { defineServerPlugin } from "@openrin/plugin-kernel/server";
import { MONITORS_MIGRATIONS } from "./migrations.ts";
import { executeMonitorProbe, type MonitorRow, type ProbeOutcome } from "./server/probe.ts";
import { listPublicMonitors } from "./server/repository.ts";
import { createMonitorResourceSpec } from "./server/resource.ts";
import { createPublicMonitorRoutes } from "./server/routes-public.ts";

export { MONITORS_MIGRATIONS };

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

    const probeByIdOrSlug = async (idOrSlug: string | number): Promise<ProbeOutcome | null> => {
      const key = String(idOrSlug).trim();
      if (!key) return null;
      const isNumeric = /^\d+$/.test(key);
      const row = await dbSvc.raw
        .prepare(
          isNumeric
            ? "SELECT * FROM status_monitors WHERE id = ? LIMIT 1"
            : "SELECT * FROM status_monitors WHERE slug = ? LIMIT 1",
        )
        .bind(isNumeric ? Number(key) : key)
        .first<MonitorRow>();
      if (!row) return null;
      const outcome = await executeMonitorProbe(dbSvc.raw, row);
      await settingsSvc.bumpCacheEpoch();
      await emitStatusChange(outcome, row.url);
      return outcome;
    };

    ctx.provide("monitors", { probeMonitor: probeByIdOrSlug });
    ctx.onDispose(router.route("/v1/monitors", createPublicMonitorRoutes()));

    ctx.inject(["notifier"], (nCtx) => {
      const notifier = nCtx.require("notifier");
      if (!notifier.registerEvent) return;
      nCtx.onDispose(
        notifier.registerEvent({
          id: "monitor.down",
          name: "Monitor Down",
          description: "Triggered when an enabled monitor probe transitions to down.",
          i18n: {
            "zh-CN": { name: "监控目标离线", description: "启用的监控目标探测转为离线时触发" },
            "zh-TW": { name: "監控目標離線", description: "啟用的監控目標探測轉為離線時觸發" },
            ja: {
              name: "監視ターゲット停止",
              description: "有効な監視ターゲットが停止状態に遷移したときに送信",
            },
          },
          variables: [
            "siteName",
            "title",
            "content",
            "url",
            "monitorSlug",
            "statusCode",
            "latencyMs",
          ],
          defaultTemplate: {
            subject: "[{{siteName}}] Monitor down: {{title}}",
            body: "Monitor: {{title}}\nDetails: {{content}}\nURL: {{url}}\nTime: {{timestamp}}",
          },
          samplePayload: {
            title: "Main API",
            summary: "HTTP 503 (412 ms)",
            url: "https://api.example.com/health",
            monitorSlug: "main-api",
            statusCode: 503,
            latencyMs: 412,
          },
        }),
      );
      nCtx.onDispose(
        notifier.registerEvent({
          id: "monitor.recovered",
          name: "Monitor Recovered",
          description: "Triggered when a down monitor recovers to operational.",
          i18n: {
            "zh-CN": { name: "监控目标恢复", description: "离线监控目标恢复正常运行时触发" },
            "zh-TW": { name: "監控目標恢復", description: "離線監控目標恢復正常運作時觸發" },
            ja: {
              name: "監視ターゲット復旧",
              description: "停止中の監視ターゲットが正常稼働に復旧したときに送信",
            },
          },
          variables: [
            "siteName",
            "title",
            "content",
            "url",
            "monitorSlug",
            "statusCode",
            "latencyMs",
          ],
          defaultTemplate: {
            subject: "[{{siteName}}] Monitor recovered: {{title}}",
            body: "Monitor: {{title}} is back online.\nDetails: {{content}}\nURL: {{url}}\nTime: {{timestamp}}",
          },
          samplePayload: {
            title: "Main API",
            summary: "HTTP 200 (84 ms)",
            url: "https://api.example.com/health",
            monitorSlug: "main-api",
            statusCode: 200,
            latencyMs: 84,
          },
        }),
      );
    });

    ctx.inject(["cron"], (cCtx) => {
      const cron = cCtx.require("cron");
      const queue = ctx.service("queue");
      cCtx.onDispose(
        cron.register("monitors:schedule", async ({ db, env, execCtx }) => {
          const res = await db
            .prepare("SELECT * FROM status_monitors WHERE enabled = 1 ORDER BY id ASC")
            .all<MonitorRow>();
          for (const monitor of res.results ?? []) {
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
          }
        }),
      );
    });

    ctx.inject(["queue"], (qCtx) => {
      const queue = qCtx.require("queue");
      qCtx.onDispose(
        queue.register("monitors:probe", async (data, taskCtx) => {
          const monitorId = Number(data.monitorId);
          if (!Number.isInteger(monitorId) || monitorId <= 0) return;
          const row = await taskCtx.db
            .prepare("SELECT * FROM status_monitors WHERE id = ? LIMIT 1")
            .bind(monitorId)
            .first<MonitorRow>();
          if (!row || !row.enabled) return;
          const outcome = await executeMonitorProbe(taskCtx.db, row);
          await settingsSvc.bumpCacheEpoch();
          await emitStatusChange(outcome, row.url);
        }),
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
