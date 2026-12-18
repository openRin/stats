import type { AssertExactDictionary, FlattenDictionaryKeys } from "@openrin/i18n";
import { defineAdminPlugin } from "@openrin/plugin-kernel/admin";
import MonitorOverviewWidget from "./admin/MonitorOverviewWidget.vue";

const ADMIN_MONITOR_MESSAGES = {
  en: {
    adminMonitors: {
      title: "Service Monitors",
      manage: "Manage",
      loading: "Loading monitor status…",
      empty: "No monitors configured yet.",
      operational: "Operational",
      degraded: "Degraded",
      down: "Down",
      avgLatency: "Avg Latency",
    },
  },
  "zh-CN": {
    adminMonitors: {
      title: "服务监控概览",
      manage: "管理监控",
      loading: "正在加载监控状态…",
      empty: "暂未配置监控目标。",
      operational: "运行正常",
      degraded: "性能降级",
      down: "服务中断",
      avgLatency: "平均延迟",
    },
  },
  "zh-TW": {
    adminMonitors: {
      title: "服務監控概覽",
      manage: "管理監控",
      loading: "正在載入監控狀態…",
      empty: "尚未設定監控目標。",
      operational: "運作正常",
      degraded: "效能降級",
      down: "服務中斷",
      avgLatency: "平均延遲",
    },
  },
  ja: {
    adminMonitors: {
      title: "サービス監視",
      manage: "管理",
      loading: "監視ステータスを読み込み中…",
      empty: "監視ターゲットがまだありません。",
      operational: "正常稼働",
      degraded: "低下",
      down: "停止中",
      avgLatency: "平均レイテンシ",
    },
  },
} as const;

type MonitorBaseMessages = typeof ADMIN_MONITOR_MESSAGES.en;
export type AssertMonitorLocaleParity = [
  AssertExactDictionary<MonitorBaseMessages, (typeof ADMIN_MONITOR_MESSAGES)["zh-CN"]>,
  AssertExactDictionary<MonitorBaseMessages, (typeof ADMIN_MONITOR_MESSAGES)["zh-TW"]>,
  AssertExactDictionary<MonitorBaseMessages, (typeof ADMIN_MONITOR_MESSAGES)["ja"]>,
];

export type MonitorI18nKey = FlattenDictionaryKeys<MonitorBaseMessages>;

declare module "@openrin/i18n" {
  interface I18nKeyRegistry extends Record<MonitorI18nKey, true> {}
}

export const monitorsAdminPlugin = defineAdminPlugin({
  id: "monitors",
  inject: { required: ["admin"] },
  apply(ctx) {
    const admin = ctx.require("admin");
    for (const [locale, messages] of Object.entries(ADMIN_MONITOR_MESSAGES)) {
      ctx.onDispose(admin.addMessages(locale, messages));
    }
    ctx.onDispose(
      admin.addSlot("dashboard:widgets", {
        id: "monitors-overview",
        component: MonitorOverviewWidget,
        order: 5,
      }),
    );
  },
});

export default monitorsAdminPlugin;
