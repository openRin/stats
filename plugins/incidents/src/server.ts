import { isMissingTableError } from "@openrin/core";
import { chunkArray } from "@openrin/db";
import type { ResourceRuntimeService } from "@openrin/edge-core/resources";
import { defineServerPlugin } from "@openrin/plugin-kernel/server";
import {
  isD1ReadOnlyOrQuotaError,
  runQueueTaskWithD1QuotaAck,
} from "../../monitors/src/server/d1-errors.ts";
import { INCIDENTS_MIGRATIONS } from "./migrations.ts";
import { parseInboundAlertEmail } from "./server/email-parser.ts";
import { INCIDENT_NOTIFICATION_EVENTS } from "./server/events.ts";
import { registerIncidentMcpTools } from "./server/mcp-tools.ts";
import { type IncidentRow, openIncident, resolveIncidentById } from "./server/repository.ts";
import { createIncidentResourceSpec } from "./server/resource.ts";
import { createPublicIncidentRoutes } from "./server/routes-public.ts";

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
    optional: ["email", "mcp", "resources", "notifier", "queue"],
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
      for (const event of INCIDENT_NOTIFICATION_EVENTS) {
        nCtx.onDispose(notifier.registerEvent(event));
      }
    });

    ctx.on("monitor:status-changed", async (rawEvent) => {
      const ev = rawEvent as MonitorStatusChangedEvent;
      if (!ev?.slug) return;
      try {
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
      } catch (err) {
        if (isMissingTableError(err)) {
          console.warn(
            "[incidents:monitor-status-changed] Skipping incident sync because incident tables are missing:",
            err,
          );
          return;
        }
        if (isD1ReadOnlyOrQuotaError(err)) {
          console.warn(
            "[incidents:monitor-status-changed] Skipping incident sync due to D1 read-only/quota:",
            err,
          );
          return;
        }
        throw err;
      }
    });

    ctx.inject(["email"], (emailCtx) => {
      const email = emailCtx.require("email");
      emailCtx.onDispose(
        email.register("incidents:inbound-alert", async ({ db, message }) => {
          try {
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
          } catch (err) {
            if (isMissingTableError(err)) {
              console.warn(
                "[incidents:inbound-alert] Skipping inbound alert because incident tables are missing:",
                err,
              );
              return;
            }
            if (isD1ReadOnlyOrQuotaError(err)) {
              console.warn(
                "[incidents:inbound-alert] Skipping inbound alert due to D1 read-only/quota:",
                err,
              );
              return;
            }
            throw err;
          }
        }),
      );
    });

    const enqueueResolveBatch = async (ids: readonly string[]): Promise<boolean> => {
      const queue = ctx.service("queue");
      if (!queue) return false;
      const tasks = chunkArray(ids, 20).map((chunk) => ({
        type: "incidents:resolve-batch",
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

    ctx.inject(["queue"], (qCtx) => {
      const queue = qCtx.require("queue");
      qCtx.onDispose(
        queue.register("incidents:resolve-batch", (data, taskCtx) =>
          runQueueTaskWithD1QuotaAck("incidents:resolve-batch", async () => {
            const rawIds = Array.isArray(data.ids) ? data.ids : [];
            const ids = [
              ...new Set(
                rawIds.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0),
              ),
            ].slice(0, 20);
            if (ids.length === 0) return;
            let resolvedAny = false;
            for (const id of ids) {
              const res = await resolveIncidentById(
                taskCtx.db,
                id,
                "Marked resolved from admin console.",
              );
              if (res) {
                resolvedAny = true;
                await emitIncidentResolved(res);
              }
            }
            if (resolvedAny) {
              await settingsSvc.bumpCacheEpoch();
            }
          }),
        ),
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
            enqueueResolveBatch,
          }),
        ),
      );
    });

    ctx.inject(["mcp"], (mcpCtx) => {
      registerIncidentMcpTools({
        mcp: mcpCtx.require("mcp") as Parameters<typeof registerIncidentMcpTools>[0]["mcp"],
        onDispose: (disposer) => mcpCtx.onDispose(disposer),
        rawDb: dbSvc.raw,
        settingsSvc,
        emitIncidentOpened,
        emitIncidentResolved,
      });
    });
  },
});

export default incidentsServerPlugin;
