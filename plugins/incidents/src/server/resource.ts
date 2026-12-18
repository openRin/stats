import type { RinD1Database } from "@openrin/contracts";
import { chunkArray } from "@openrin/db";
import {
  deleteD1ResourceRow,
  EdgeD1Driver,
  insertD1ResourceRow,
  queryD1ResourceList,
  updateD1ResourceRow,
} from "@openrin/edge-core";
import type { AdminResourceSpec } from "@openrin/edge-core/resources";
import type { SettingsService } from "@openrin/plugin-kernel/server";
import {
  INCIDENT_CREATE_COLS,
  INCIDENT_FILTER_COLS,
  INCIDENT_SEARCH_COLS,
  INCIDENT_SELECT_COLS,
  INCIDENT_TABLE_SOURCE,
  INCIDENT_UPDATE_COLS,
  type IncidentRow,
  resolveIncidentById,
} from "./repository.ts";
import { INCIDENT_COLUMNS, INCIDENT_FILTERS, INCIDENT_FORM_FIELDS } from "./resource-schema.ts";

export function createIncidentResourceSpec(opts: {
  rawDb: RinD1Database;
  settingsSvc: SettingsService;
  emitIncidentOpened: (incident: IncidentRow) => Promise<void>;
  emitIncidentResolved: (incident: IncidentRow) => Promise<void>;
  enqueueResolveBatch?: (ids: readonly string[]) => Promise<boolean>;
}): AdminResourceSpec {
  const edgeDb = new EdgeD1Driver(opts.rawDb as never);
  return {
    id: "events",
    label: "Incidents",
    i18n: { en: "Incidents", "zh-CN": "故障事件", "zh-TW": "故障事件", ja: "インシデント" },
    icon: "alert-triangle",
    navOrder: 20,
    permission: "site:manage",
    source: {
      kind: "adapter",
      async list(q) {
        return queryD1ResourceList(
          edgeDb,
          "incidents",
          INCIDENT_TABLE_SOURCE,
          INCIDENT_SELECT_COLS,
          INCIDENT_SEARCH_COLS,
          INCIDENT_FILTER_COLS,
          q,
        );
      },
      async create(data) {
        const nowIso = new Date().toISOString();
        const status = String(data.status ?? "investigating");
        const row = await insertD1ResourceRow(
          edgeDb,
          "incidents",
          INCIDENT_TABLE_SOURCE,
          {
            ...data,
            source: String(data.source ?? "").trim() || "manual",
            summary: String(data.summary ?? "").trim() || String(data.title ?? ""),
            started_at: nowIso,
            resolved_at: status === "resolved" ? nowIso : null,
            created_at: nowIso,
            updated_at: nowIso,
          },
          INCIDENT_CREATE_COLS,
        );
        await opts.settingsSvc.bumpCacheEpoch();
        const typed = row as unknown as IncidentRow;
        if (typed.status === "resolved") {
          await opts.emitIncidentResolved(typed);
        } else {
          await opts.emitIncidentOpened(typed);
        }
        return row;
      },
      async update(id, data) {
        const nowIso = new Date().toISOString();
        const nextData: Record<string, unknown> = { ...data, updated_at: nowIso };
        if (data.status === "resolved") {
          nextData.resolved_at = nowIso;
        } else if (typeof data.status === "string" && data.status !== "resolved") {
          nextData.resolved_at = null;
        }
        const row = await updateD1ResourceRow(
          edgeDb,
          "incidents",
          INCIDENT_TABLE_SOURCE,
          id,
          nextData,
          INCIDENT_UPDATE_COLS,
        );
        if (row) {
          await opts.settingsSvc.bumpCacheEpoch();
          if (data.status === "resolved") {
            await opts.emitIncidentResolved(row as unknown as IncidentRow);
          }
        }
        return row;
      },
      async remove(id) {
        const ok = await deleteD1ResourceRow(edgeDb, "incidents", INCIDENT_TABLE_SOURCE, id);
        if (ok) await opts.settingsSvc.bumpCacheEpoch();
        return ok;
      },
    },
    columns: INCIDENT_COLUMNS,
    filters: INCIDENT_FILTERS,
    form: {
      fields: INCIDENT_FORM_FIELDS,
    },
    actions: [
      {
        id: "acknowledge",
        label: "Acknowledge",
        i18n: {
          en: "Acknowledge",
          "zh-CN": "确认故障",
          "zh-TW": "確認故障",
          ja: "確認済みにする",
        },
        scope: "both",
        async handler({ ids, db }) {
          const uniqueIds = [...new Set(ids.map((id) => String(id).trim()).filter(Boolean))].slice(
            0,
            200,
          );
          if (uniqueIds.length === 0) return { updated: 0 };
          const nowIso = new Date().toISOString();
          for (const chunk of chunkArray(uniqueIds, 80)) {
            const placeholders = chunk.map(() => "?").join(", ");
            await db.exec(
              `UPDATE status_incidents SET status = 'identified', updated_at = ? WHERE id IN (${placeholders}) AND status = 'investigating'`,
              [nowIso, ...chunk],
            );
          }
          await opts.settingsSvc.bumpCacheEpoch();
          return { updated: uniqueIds.length };
        },
      },
      {
        id: "resolve",
        label: "Resolve",
        i18n: {
          en: "Resolve",
          "zh-CN": "标记恢复",
          "zh-TW": "標記恢復",
          ja: "解決済みにする",
        },
        scope: "both",
        confirm: "Mark the selected incident(s) as resolved?",
        confirmI18n: {
          en: "Mark the selected incident(s) as resolved?",
          "zh-CN": "确认将选中的故障事件标记为已恢复吗？",
          "zh-TW": "確認將選取的故障事件標記為已恢復嗎？",
          ja: "選択したインシデントを解決済みにしますか？",
        },
        async handler({ ids }) {
          const uniqueIds = [...new Set(ids.map((id) => String(id).trim()).filter(Boolean))].slice(
            0,
            200,
          );
          if (uniqueIds.length === 0) return { updated: 0 };
          if (uniqueIds.length > 20 && opts.enqueueResolveBatch) {
            const queued = await opts.enqueueResolveBatch(uniqueIds);
            if (queued) {
              return {
                updated: 0,
                message: `Queued ${uniqueIds.length} incident resolution(s) for background execution.`,
              };
            }
          }
          let updated = 0;
          for (const rawId of uniqueIds) {
            const res = await resolveIncidentById(
              opts.rawDb,
              Number(rawId),
              "Marked resolved from admin console.",
            );
            if (res) {
              updated += 1;
              await opts.emitIncidentResolved(res);
            }
          }
          if (updated > 0) {
            await opts.settingsSvc.bumpCacheEpoch();
          }
          return { updated };
        },
      },
    ],
  };
}
