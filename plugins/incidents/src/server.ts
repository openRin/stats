import type { ResourceRuntimeService } from "@openrin/edge-core/resources";
import { defineServerPlugin } from "@openrin/plugin-kernel/server";
import { parseInboundAlertEmail } from "./email-parser.ts";
import { INCIDENTS_MIGRATIONS } from "./migrations.ts";
import { type IncidentRow, openIncident, resolveIncidentById } from "./repository.ts";
import { createIncidentResourceSpec } from "./resource.ts";
import { createPublicIncidentRoutes } from "./routes-public.ts";

export { INCIDENTS_MIGRATIONS };

interface MonitorStatusChangedEvent {
  monitorId: number;
  slug: string;
  name: string;
  previousStatus: string;
  currentStatus: string;
  statusCode: number | null;
  latencyMs: number;
  error: string | null;
  checkedAt: string;
}

export const incidentsServerPlugin = defineServerPlugin({
  id: "incidents",
  name: "Incident Desk",
  description: "Automated incident lifecycle from monitor events and inbound alert emails",
  defaultEnabled: true,
  ownedTables: ["status_incidents", "status_incident_updates"],
  migrations: INCIDENTS_MIGRATIONS,
  inject: {
    required: ["router", "db", "settings"],
    optional: ["email", "mcp", "resources", "notifier"],
  },
  apply(ctx) {
    const router = ctx.require("router");
    const dbSvc = ctx.require("db");
    const settingsSvc = ctx.require("settings");

    const emitIncidentOpened = async (incident: IncidentRow) => {
      await ctx.emit.parallel("incident:opened", incident);
      const notifier = ctx.service("notifier");
      if (notifier) {
        await notifier.notify("incident.opened", {
          title: incident.title,
          summary: incident.summary,
          severity: incident.severity,
          source: incident.source,
          monitorSlug: incident.monitor_slug ?? "",
          status: incident.status,
        });
      }
    };

    const emitIncidentResolved = async (incident: IncidentRow) => {
      await ctx.emit.parallel("incident:resolved", incident);
      const notifier = ctx.service("notifier");
      if (notifier) {
        await notifier.notify("incident.resolved", {
          title: incident.title,
          summary: incident.summary,
          severity: incident.severity,
          source: incident.source,
          monitorSlug: incident.monitor_slug ?? "",
          status: incident.status,
        });
      }
    };

    ctx.onDispose(router.route("/v1/incidents", createPublicIncidentRoutes()));

    ctx.inject(["notifier"], (nCtx) => {
      const notifier = nCtx.require("notifier");
      if (!notifier.registerEvent) return;
      nCtx.onDispose(
        notifier.registerEvent({
          id: "incident.opened",
          name: "Incident Opened",
          description: "Triggered when a new service incident is created.",
          i18n: {
            "zh-CN": { name: "故障事件开启", description: "新建或自动触发故障事件时发送" },
            "zh-TW": { name: "故障事件開啟", description: "新增或自動觸發故障事件時發送" },
            ja: {
              name: "インシデント発生",
              description: "新しいインシデントが作成されたときに送信",
            },
          },
          variables: [
            "siteName",
            "title",
            "content",
            "severity",
            "source",
            "monitorSlug",
            "status",
          ],
          samplePayload: {
            title: "Main API is down",
            summary: "HTTP 503 returned from edge probe",
            severity: "critical",
            source: "monitor",
            monitorSlug: "main-api",
            status: "investigating",
          },
        }),
      );
      nCtx.onDispose(
        notifier.registerEvent({
          id: "incident.resolved",
          name: "Incident Resolved",
          description: "Triggered when an active service incident is resolved.",
          i18n: {
            "zh-CN": {
              name: "故障事件已恢复",
              description: "进行中的故障事件标记为已恢复时发送",
            },
            "zh-TW": {
              name: "故障事件已恢復",
              description: "進行中的故障事件標記為已恢復時發送",
            },
            ja: {
              name: "インシデント解決",
              description: "対応中のインシデントが解決済みに遷移したときに送信",
            },
          },
          variables: [
            "siteName",
            "title",
            "content",
            "severity",
            "source",
            "monitorSlug",
            "status",
          ],
          samplePayload: {
            title: "Main API is down",
            summary: "Service recovered and latency normalized",
            severity: "critical",
            source: "monitor",
            monitorSlug: "main-api",
            status: "resolved",
          },
        }),
      );
    });

    ctx.on("monitor:status-changed", async (rawEvent) => {
      const ev = rawEvent as MonitorStatusChangedEvent;
      if (!ev?.slug) return;
      if (ev.currentStatus === "down") {
        const active = await dbSvc.raw
          .prepare(
            "SELECT id FROM status_incidents WHERE monitor_slug = ? AND status != 'resolved' LIMIT 1",
          )
          .bind(ev.slug)
          .first<{ id: number }>();
        if (active) return;
        const summary =
          ev.error || `Monitor ${ev.name} failed probe (${ev.statusCode ?? "timeout"})`;
        const opened = await openIncident(dbSvc.raw, {
          title: `${ev.name} is down`,
          severity: "critical",
          source: "monitor",
          monitorSlug: ev.slug,
          summary,
          message: `Automated alert: ${summary}`,
        });
        await settingsSvc.bumpCacheEpoch();
        await emitIncidentOpened(opened);
      } else if (ev.currentStatus === "operational") {
        const active = await dbSvc.raw
          .prepare(
            "SELECT id FROM status_incidents WHERE monitor_slug = ? AND source = 'monitor' AND status != 'resolved' LIMIT 1",
          )
          .bind(ev.slug)
          .first<{ id: number }>();
        if (!active) return;
        const resolved = await resolveIncidentById(
          dbSvc.raw,
          active.id,
          `Monitor ${ev.name} recovered (${ev.latencyMs} ms).`,
        );
        if (resolved) {
          await settingsSvc.bumpCacheEpoch();
          await emitIncidentResolved(resolved);
        }
      }
    });

    ctx.inject(["email"], (emailCtx) => {
      const email = emailCtx.require("email");
      emailCtx.onDispose(
        email.register("incidents:inbound-alert", async ({ db, message }) => {
          const parsed = await parseInboundAlertEmail(message);
          const opened = await openIncident(db, {
            title: parsed.subject,
            severity: parsed.severity,
            source: "email",
            monitorSlug: parsed.monitorSlug,
            summary: parsed.summary,
            reporterEmail: parsed.from,
            message: `Created from inbound alert email (${parsed.from}).`,
          });
          await settingsSvc.bumpCacheEpoch();
          await emitIncidentOpened(opened);
        }),
      );
    });

    ctx.inject(["resources"], (resCtx) => {
      const resources = resCtx.require("resources") as ResourceRuntimeService;
      resCtx.onDispose(
        resources.register(
          "incidents",
          createIncidentResourceSpec({
            rawDb: dbSvc.raw,
            settingsSvc,
            emitIncidentOpened,
            emitIncidentResolved,
          }),
        ),
      );
    });

    ctx.inject(["mcp"], (mcpCtx) => {
      const mcp = mcpCtx.require("mcp");
      mcpCtx.onDispose(
        mcp.registerTool({
          name: "list_incidents",
          description: "List recent service incidents and their current status.",
          inputSchema: { type: "object", properties: {} },
          mutating: false,
          async execute(_args, execCtx) {
            const res = await execCtx.rawDb
              .prepare("SELECT * FROM status_incidents ORDER BY started_at DESC, id DESC LIMIT 50")
              .all();
            return { data: { items: res.results ?? [] } };
          },
        }),
      );
      mcpCtx.onDispose(
        mcp.registerTool({
          name: "create_incident",
          description: "Open a new incident manually.",
          inputSchema: {
            type: "object",
            properties: {
              title: { type: "string" },
              severity: { type: "string", enum: ["critical", "major", "minor"] },
              summary: { type: "string" },
              monitorSlug: { type: "string" },
            },
            required: ["title"],
          },
          mutating: true,
          anyPermissions: ["site:manage"],
          async execute(args) {
            const title = String(args.title ?? "").trim();
            if (!title) return { data: { error: "Title is required" }, isError: true };
            const severity = String(args.severity ?? "major");
            const summary = String(args.summary ?? title);
            const monitorSlug =
              typeof args.monitorSlug === "string" && args.monitorSlug.trim()
                ? args.monitorSlug.trim()
                : null;
            const opened = await openIncident(dbSvc.raw, {
              title,
              severity,
              source: "mcp",
              monitorSlug,
              summary,
              message: "Opened via MCP tool.",
            });
            await settingsSvc.bumpCacheEpoch();
            await emitIncidentOpened(opened);
            return { data: opened, mutated: true };
          },
        }),
      );
      mcpCtx.onDispose(
        mcp.registerTool({
          name: "resolve_incident",
          description: "Resolve an active incident by ID.",
          inputSchema: {
            type: "object",
            properties: {
              id: { type: "integer" },
              message: { type: "string" },
            },
            required: ["id"],
          },
          mutating: true,
          anyPermissions: ["site:manage"],
          async execute(args) {
            const id = Number(args.id);
            const msg = String(args.message ?? "Resolved via MCP tool.").trim();
            const resolved = await resolveIncidentById(dbSvc.raw, id, msg);
            if (!resolved) {
              return { data: { error: `Active incident #${id} not found` }, isError: true };
            }
            await settingsSvc.bumpCacheEpoch();
            await emitIncidentResolved(resolved);
            return { data: resolved, mutated: true };
          },
        }),
      );
    });
  },
});

export default incidentsServerPlugin;
