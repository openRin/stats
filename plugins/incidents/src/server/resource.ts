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
import { INCIDENT_FORM_FIELDS } from "./resource-schema.ts";

export function createIncidentResourceSpec(opts: {
  rawDb: RinD1Database;
  settingsSvc: SettingsService;
  emitIncidentOpened: (incident: IncidentRow) => Promise<void>;
  emitIncidentResolved: (incident: IncidentRow) => Promise<void>;
}): AdminResourceSpec {
  const edgeDb = new EdgeD1Driver(opts.rawDb as never);
  return {
    id: "events",
    label: "Incidents",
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
    columns: [
      {
        key: "title",
        label: "Title",
        searchable: true,
        sortable: true,
        i18n: { en: "Title", "zh-CN": "标题", "zh-TW": "標題", ja: "タイトル" },
        role: "title",
      } as never,
      {
        key: "severity",
        label: "Severity",
        type: "badge",
        badgeTones: { critical: "danger", major: "warning", minor: "muted" },
        i18n: { en: "Severity", "zh-CN": "严重程度", "zh-TW": "嚴重程度", ja: "重要度" },
        role: "badge",
        badgeLabels: {
          critical: { en: "Critical", "zh-CN": "严重", "zh-TW": "嚴重", ja: "緊急" },
          major: { en: "Major", "zh-CN": "重要", "zh-TW": "重要", ja: "重要" },
          minor: { en: "Minor", "zh-CN": "轻微", "zh-TW": "輕微", ja: "軽微" },
        },
      } as never,
      {
        key: "status",
        label: "Status",
        type: "badge",
        badgeTones: {
          investigating: "danger",
          identified: "warning",
          monitoring: "accent",
          resolved: "success",
        },
        i18n: { en: "Status", "zh-CN": "状态", "zh-TW": "狀態", ja: "状態" },
        role: "badge",
        badgeLabels: {
          investigating: {
            en: "Investigating",
            "zh-CN": "排查中",
            "zh-TW": "排查中",
            ja: "調査中",
          },
          identified: { en: "Identified", "zh-CN": "已定位", "zh-TW": "已定位", ja: "特定済み" },
          monitoring: { en: "Monitoring", "zh-CN": "观察中", "zh-TW": "觀察中", ja: "監視中" },
          resolved: { en: "Resolved", "zh-CN": "已恢复", "zh-TW": "已恢復", ja: "解決済み" },
        },
      } as never,
      {
        key: "summary",
        label: "Summary",
        searchable: true,
        i18n: { en: "Summary", "zh-CN": "摘要", "zh-TW": "摘要", ja: "概要" },
        role: "subtitle",
      } as never,
      {
        key: "source",
        label: "Source",
        i18n: { en: "Source", "zh-CN": "来源", "zh-TW": "來源", ja: "発生元" },
        role: "meta",
      } as never,
      {
        key: "monitor_slug",
        label: "Monitor",
        i18n: { en: "Monitor", "zh-CN": "关联监控", "zh-TW": "關聯監控", ja: "対象監視" },
        role: "meta",
      } as never,
      {
        key: "started_at",
        label: "Started",
        type: "date",
        i18n: { en: "Started", "zh-CN": "开始时间", "zh-TW": "開始時間", ja: "発生日時" },
        role: "meta",
      } as never,
    ],
    filters: [
      {
        key: "status",
        label: "Status",
        i18n: { en: "Status", "zh-CN": "状态", "zh-TW": "狀態", ja: "状態" },
        options: [
          {
            label: "Investigating",
            value: "investigating",
            i18n: { en: "Investigating", "zh-CN": "排查中", "zh-TW": "排查中", ja: "調査中" },
          },
          {
            label: "Identified",
            value: "identified",
            i18n: { en: "Identified", "zh-CN": "已定位", "zh-TW": "已定位", ja: "特定済み" },
          },
          {
            label: "Monitoring",
            value: "monitoring",
            i18n: { en: "Monitoring", "zh-CN": "观察中", "zh-TW": "觀察中", ja: "監視中" },
          },
          {
            label: "Resolved",
            value: "resolved",
            i18n: { en: "Resolved", "zh-CN": "已恢复", "zh-TW": "已恢復", ja: "解決済み" },
          },
        ],
      } as never,
      {
        key: "severity",
        label: "Severity",
        i18n: { en: "Severity", "zh-CN": "严重程度", "zh-TW": "嚴重程度", ja: "重要度" },
        options: [
          {
            label: "Critical",
            value: "critical",
            i18n: { en: "Critical", "zh-CN": "严重", "zh-TW": "嚴重", ja: "緊急" },
          },
          {
            label: "Major",
            value: "major",
            i18n: { en: "Major", "zh-CN": "重要", "zh-TW": "重要", ja: "重要" },
          },
          {
            label: "Minor",
            value: "minor",
            i18n: { en: "Minor", "zh-CN": "轻微", "zh-TW": "輕微", ja: "軽微" },
          },
        ],
      } as never,
    ],
    form: {
      fields: INCIDENT_FORM_FIELDS as never,
    },
    actions: [
      {
        id: "acknowledge",
        label: "Acknowledge",
        scope: "both",
        async handler({ ids, db }) {
          if (ids.length === 0) return { updated: 0 };
          const nowIso = new Date().toISOString();
          for (const chunk of chunkArray(ids, 80)) {
            const placeholders = chunk.map(() => "?").join(", ");
            await db.exec(
              `UPDATE status_incidents SET status = 'identified', updated_at = ? WHERE id IN (${placeholders}) AND status = 'investigating'`,
              [nowIso, ...chunk],
            );
          }
          return { updated: ids.length };
        },
      },
      {
        id: "resolve",
        label: "Resolve",
        scope: "both",
        confirm: "Mark the selected incident(s) as resolved?",
        async handler({ ids }) {
          let updated = 0;
          for (const rawId of ids) {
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
          return { updated };
        },
      },
    ],
  };
}
