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
import type { ProbeOutcome } from "./probe.ts";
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

export function createMonitorResourceSpec(opts: {
  rawDb: RinD1Database;
  settingsSvc: SettingsService;
  probeByIdOrSlug: (idOrSlug: string | number) => Promise<ProbeOutcome | null>;
}): AdminResourceSpec {
  const edgeDb = new EdgeD1Driver(opts.rawDb as never);
  return {
    id: "targets",
    label: "Monitors",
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
        const slug = await generateUniqueMonitorSlug(opts.rawDb, String(data.name ?? ""));
        const enabled = data.enabled === false || data.enabled === 0 ? 0 : 1;
        const row = await insertD1ResourceRow(
          edgeDb,
          "monitors",
          MONITOR_TABLE_SOURCE,
          { ...data, slug, enabled },
          MONITOR_CREATE_COLS,
        );
        await opts.settingsSvc.bumpCacheEpoch();
        return normalizeMonitorRow(row);
      },
      async update(id, data) {
        const nextData: Record<string, unknown> = { ...data };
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
      } as never,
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
      } as never,
      {
        key: "enabled",
        label: "Enabled",
        type: "boolean",
        i18n: { en: "Enabled", "zh-CN": "启用", "zh-TW": "啟用", ja: "有効" },
        role: "badge",
      } as never,
      {
        key: "url",
        label: "URL",
        type: "url",
        searchable: true,
        i18n: { en: "URL", "zh-CN": "目标地址", "zh-TW": "目標網址", ja: "URL" },
        role: "subtitle",
      } as never,
      {
        key: "group_name",
        label: "Group",
        sortable: true,
        i18n: { en: "Group", "zh-CN": "分组", "zh-TW": "分組", ja: "グループ" },
        role: "meta",
      } as never,
      {
        key: "last_latency_ms",
        label: "Latency",
        type: "number",
        i18n: { en: "Latency", "zh-CN": "延迟", "zh-TW": "延遲", ja: "レイテンシ" },
        role: "meta",
        suffix: " ms",
      } as never,
      {
        key: "last_checked_at",
        label: "Checked At",
        type: "date",
        i18n: { en: "Last Check", "zh-CN": "最近探测", "zh-TW": "最近探測", ja: "最終確認" },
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
      } as never,
    ],
    form: {
      fields: [
        {
          key: "name",
          label: "Name",
          type: "string",
          required: true,
          i18n: {
            en: { label: "Name", placeholder: "Main API" },
            "zh-CN": { label: "名称", placeholder: "主站接口" },
            "zh-TW": { label: "名稱", placeholder: "主站介面" },
            ja: { label: "名前", placeholder: "メイン API" },
          },
        },
        {
          key: "url",
          label: "Target URL",
          type: "url",
          required: true,
          i18n: {
            en: { label: "Target URL", placeholder: "https://example.com/health" },
            "zh-CN": { label: "探测地址", placeholder: "https://example.com/health" },
            "zh-TW": { label: "探測網址", placeholder: "https://example.com/health" },
            ja: { label: "監視 URL", placeholder: "https://example.com/health" },
          },
        },
        {
          key: "enabled",
          label: "Enabled",
          type: "boolean",
          defaultValue: true,
          i18n: {
            en: { label: "Enable periodic probing" },
            "zh-CN": { label: "启用定时探测" },
            "zh-TW": { label: "啟用定時探測" },
            ja: { label: "定期プローブを有効にする" },
          },
        },
        {
          key: "group_name",
          label: "Group",
          type: "string",
          defaultValue: "Core",
          section: "advanced",
          i18n: {
            en: { label: "Group" },
            "zh-CN": { label: "分组名称" },
            "zh-TW": { label: "分組名稱" },
            ja: { label: "グループ" },
          },
        } as never,
        {
          key: "method",
          label: "HTTP Method",
          type: "select",
          defaultValue: "GET",
          section: "advanced",
          i18n: {
            en: { label: "HTTP Method" },
            "zh-CN": { label: "请求方法" },
            "zh-TW": { label: "請求方法" },
            ja: { label: "HTTP メソッド" },
          },
          options: [
            { label: "GET", value: "GET" },
            { label: "HEAD", value: "HEAD" },
          ],
        } as never,
        {
          key: "expected_status",
          label: "Expected HTTP Status",
          type: "number",
          defaultValue: 200,
          section: "advanced",
          i18n: {
            en: { label: "Expected HTTP Status" },
            "zh-CN": { label: "期望状态码" },
            "zh-TW": { label: "預期狀態碼" },
            ja: { label: "期待 HTTP ステータス" },
          },
        } as never,
        {
          key: "timeout_ms",
          label: "Timeout (ms)",
          type: "number",
          defaultValue: 5000,
          section: "advanced",
          i18n: {
            en: { label: "Timeout (ms)" },
            "zh-CN": { label: "超时时间（毫秒）" },
            "zh-TW": { label: "逾時時間（毫秒）" },
            ja: { label: "タイムアウト (ms)" },
          },
        } as never,
        {
          key: "interval_sec",
          label: "Interval (sec)",
          type: "number",
          defaultValue: 60,
          section: "advanced",
          i18n: {
            en: { label: "Check Interval (sec)" },
            "zh-CN": { label: "探测间隔（秒）" },
            "zh-TW": { label: "探測間隔（秒）" },
            ja: { label: "監視間隔（秒）" },
          },
        } as never,
      ],
    },
    actions: [
      {
        id: "probe-now",
        label: "Probe Now",
        scope: "both",
        async handler({ ids }) {
          let updated = 0;
          for (const id of ids) {
            const res = await opts.probeByIdOrSlug(id);
            if (res) updated += 1;
          }
          return { updated };
        },
      },
    ],
  };
}
