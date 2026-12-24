import type { RinD1Database } from "@openrin/contracts";
import {
  deleteD1ResourceRow,
  EdgeD1Driver,
  insertD1ResourceRow,
  queryD1ResourceList,
  updateD1ResourceRow,
} from "@openrin/edge-core";
import type { AdminResourceSpec } from "@openrin/edge-core/resources";
import type { SettingsService } from "@openrin/plugin-kernel/server";
import { AppError } from "@openrin/server/errors";
import { type ProbeOutcome, validateMonitorUrl } from "./probe.ts";
import {
  generateUniqueMonitorSlug,
  MONITOR_CREATE_COLS,
  MONITOR_FILTER_COLS,
  MONITOR_SEARCH_COLS,
  MONITOR_SELECT_COLS,
  MONITOR_TABLE_SOURCE,
  MONITOR_UPDATE_COLS,
  normalizeMonitorRow,
} from "./repository.ts";
import { MONITOR_FORM_FIELDS } from "./resource-schema.ts";

export function createMonitorResourceSpec(opts: {
  rawDb: RinD1Database;
  settingsSvc: SettingsService;
  probeByIdOrSlug: (idOrSlug: string | number) => Promise<ProbeOutcome | null>;
  enqueueProbeBatch?: (ids: readonly string[]) => Promise<boolean>;
}): AdminResourceSpec {
  const edgeDb = new EdgeD1Driver(opts.rawDb as never);
  return {
    id: "targets",
    label: "Monitors",
    i18n: { en: "Monitors", "zh-CN": "监控目标", "zh-TW": "監控目標", ja: "監視ターゲット" },
    icon: "activity",
    navOrder: 10,
    permission: "site:manage",
    source: {
      kind: "adapter",
      async list(q) {
        const res = await queryD1ResourceList(
          edgeDb,
          "monitors",
          MONITOR_TABLE_SOURCE,
          MONITOR_SELECT_COLS,
          MONITOR_SEARCH_COLS,
          MONITOR_FILTER_COLS,
          q,
        );
        return { total: res.total, items: res.items.map(normalizeMonitorRow) };
      },
      async create(data) {
        let validatedUrl: string;
        try {
          validatedUrl = validateMonitorUrl(String(data.url ?? "")).toString();
        } catch (err) {
          throw AppError.raw(
            "BAD_REQUEST",
            400,
            err instanceof Error ? err.message : "Invalid monitor URL",
          );
        }
        const slug = await generateUniqueMonitorSlug(opts.rawDb, String(data.name ?? ""));
        const enabled = data.enabled === false || data.enabled === 0 ? 0 : 1;
        const row = await insertD1ResourceRow(
          edgeDb,
          "monitors",
          MONITOR_TABLE_SOURCE,
          { ...data, url: validatedUrl, slug, enabled },
          MONITOR_CREATE_COLS,
        );
        await opts.settingsSvc.bumpCacheEpoch();
        return normalizeMonitorRow(row);
      },
      async update(id, data) {
        const nextData: Record<string, unknown> = { ...data };
        if ("url" in nextData) {
          try {
            nextData.url = validateMonitorUrl(String(nextData.url ?? "")).toString();
          } catch (err) {
            throw AppError.raw(
              "BAD_REQUEST",
              400,
              err instanceof Error ? err.message : "Invalid monitor URL",
            );
          }
        }
        if ("enabled" in nextData) {
          nextData.enabled = nextData.enabled === false || nextData.enabled === 0 ? 0 : 1;
        }
        const row = await updateD1ResourceRow(
          edgeDb,
          "monitors",
          MONITOR_TABLE_SOURCE,
          id,
          nextData,
          MONITOR_UPDATE_COLS,
        );
        if (row) {
          await opts.settingsSvc.bumpCacheEpoch();
          return normalizeMonitorRow(row);
        }
        return null;
      },
      async remove(id) {
        const ok = await deleteD1ResourceRow(edgeDb, "monitors", MONITOR_TABLE_SOURCE, id);
        if (ok) await opts.settingsSvc.bumpCacheEpoch();
        return ok;
      },
    },
    columns: [
      {
        key: "name",
        label: "Name",
        searchable: true,
        sortable: true,
        i18n: { en: "Name", "zh-CN": "名称", "zh-TW": "名稱", ja: "名前" },
        role: "title",
      },
      {
        key: "status",
        label: "Status",
        type: "badge",
        badgeTones: {
          operational: "success",
          degraded: "warning",
          down: "danger",
          unknown: "muted",
        },
        i18n: { en: "Status", "zh-CN": "状态", "zh-TW": "狀態", ja: "状態" },
        role: "badge",
        badgeLabels: {
          operational: { en: "Operational", "zh-CN": "正常", "zh-TW": "正常", ja: "正常" },
          degraded: { en: "Degraded", "zh-CN": "降级", "zh-TW": "降級", ja: "低下" },
          down: { en: "Down", "zh-CN": "中断", "zh-TW": "中斷", ja: "停止" },
          unknown: { en: "Unknown", "zh-CN": "未知", "zh-TW": "未知", ja: "不明" },
        },
      },
      {
        key: "enabled",
        label: "Enabled",
        type: "boolean",
        i18n: { en: "Enabled", "zh-CN": "启用", "zh-TW": "啟用", ja: "有効" },
        role: "badge",
      },
      {
        key: "url",
        label: "URL",
        type: "url",
        searchable: true,
        i18n: { en: "URL", "zh-CN": "目标地址", "zh-TW": "目標網址", ja: "URL" },
        role: "subtitle",
      },
      {
        key: "group_name",
        label: "Group",
        sortable: true,
        i18n: { en: "Group", "zh-CN": "分组", "zh-TW": "分組", ja: "グループ" },
        role: "meta",
      },
      {
        key: "last_latency_ms",
        label: "Latency",
        type: "number",
        i18n: { en: "Latency", "zh-CN": "延迟", "zh-TW": "延遲", ja: "レイテンシ" },
        role: "meta",
        suffix: " ms",
      },
      {
        key: "last_checked_at",
        label: "Checked At",
        type: "date",
        i18n: { en: "Last Check", "zh-CN": "最近探测", "zh-TW": "最近探測", ja: "最終確認" },
        role: "meta",
      },
    ],
    filters: [
      {
        key: "status",
        label: "Status",
        i18n: { en: "Status", "zh-CN": "状态", "zh-TW": "狀態", ja: "状態" },
        options: [
          {
            label: "Operational",
            value: "operational",
            i18n: { en: "Operational", "zh-CN": "运行正常", "zh-TW": "運作正常", ja: "正常稼働" },
          },
          {
            label: "Degraded",
            value: "degraded",
            i18n: { en: "Degraded", "zh-CN": "性能降级", "zh-TW": "效能降級", ja: "低下" },
          },
          {
            label: "Down",
            value: "down",
            i18n: { en: "Down", "zh-CN": "服务中断", "zh-TW": "服務中斷", ja: "停止" },
          },
          {
            label: "Unknown",
            value: "unknown",
            i18n: { en: "Unknown", "zh-CN": "未知", "zh-TW": "未知", ja: "不明" },
          },
        ],
      },
    ],
    form: {
      fields: MONITOR_FORM_FIELDS,
    },
    actions: [
      {
        id: "probe-now",
        label: "Probe Now",
        i18n: { en: "Probe Now", "zh-CN": "立即探测", "zh-TW": "立即探測", ja: "今すぐ確認" },
        scope: "both",
        async handler({ ids }) {
          const uniqueIds = [...new Set(ids.map((id) => String(id).trim()).filter(Boolean))].slice(
            0,
            200,
          );
          if (uniqueIds.length === 0) return { updated: 0 };
          if (uniqueIds.length > 10 && opts.enqueueProbeBatch) {
            const queued = await opts.enqueueProbeBatch(uniqueIds);
            if (queued) {
              return {
                updated: 0,
                message: `Queued ${uniqueIds.length} monitor probe(s) for background execution.`,
              };
            }
          }
          let updated = 0;
          for (const id of uniqueIds) {
            const res = await opts.probeByIdOrSlug(id);
            if (res) updated += 1;
          }
          return { updated };
        },
      },
    ],
  };
}
