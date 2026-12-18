import type { SupportedLocale } from "@openrin/contracts";
import type {
  NotificationEventDefinition,
  NotificationEventTemplate,
} from "@openrin/plugin-kernel/server";

const MONITOR_DOWN_TEMPLATES: Record<SupportedLocale, NotificationEventTemplate> = {
  en: {
    subject: "[{{siteName}}] Monitor down: {{title}}",
    body: "Monitor: {{title}}\nDetails: {{content}}\nURL: {{url}}\nTime: {{timestamp}}",
  },
  "zh-CN": {
    subject: "[{{siteName}}] 监控目标离线：{{title}}",
    body: "监控目标：{{title}}\n详情：{{content}}\n地址：{{url}}\n时间：{{timestamp}}",
  },
  "zh-TW": {
    subject: "[{{siteName}}] 監控目標離線：{{title}}",
    body: "監控目標：{{title}}\n詳情：{{content}}\n網址：{{url}}\n時間：{{timestamp}}",
  },
  ja: {
    subject: "[{{siteName}}] 監視ターゲット停止：{{title}}",
    body: "監視ターゲット：{{title}}\n詳細：{{content}}\nURL：{{url}}\n時刻：{{timestamp}}",
  },
};

const MONITOR_RECOVERED_TEMPLATES: Record<SupportedLocale, NotificationEventTemplate> = {
  en: {
    subject: "[{{siteName}}] Monitor recovered: {{title}}",
    body: "Monitor: {{title}} is back online.\nDetails: {{content}}\nURL: {{url}}\nTime: {{timestamp}}",
  },
  "zh-CN": {
    subject: "[{{siteName}}] 监控目标恢复：{{title}}",
    body: "监控目标：{{title}} 已恢复正常。\n详情：{{content}}\n地址：{{url}}\n时间：{{timestamp}}",
  },
  "zh-TW": {
    subject: "[{{siteName}}] 監控目標恢復：{{title}}",
    body: "監控目標：{{title}} 已恢復正常。\n詳情：{{content}}\n網址：{{url}}\n時間：{{timestamp}}",
  },
  ja: {
    subject: "[{{siteName}}] 監視ターゲット復旧：{{title}}",
    body: "監視ターゲット：{{title}} が正常稼働に復旧しました。\n詳細：{{content}}\nURL：{{url}}\n時刻：{{timestamp}}",
  },
};

export const MONITOR_NOTIFICATION_EVENTS: readonly NotificationEventDefinition[] = [
  {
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
      "timestamp",
    ],
    defaultTemplate: MONITOR_DOWN_TEMPLATES.en,
    defaultTemplates: MONITOR_DOWN_TEMPLATES,
    samplePayload: {
      title: "Main API",
      summary: "HTTP 503 (412 ms)",
      url: "https://api.example.com/health",
      monitorSlug: "main-api",
      statusCode: 503,
      latencyMs: 412,
    },
  },
  {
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
      "timestamp",
    ],
    defaultTemplate: MONITOR_RECOVERED_TEMPLATES.en,
    defaultTemplates: MONITOR_RECOVERED_TEMPLATES,
    samplePayload: {
      title: "Main API",
      summary: "HTTP 200 (84 ms)",
      url: "https://api.example.com/health",
      monitorSlug: "main-api",
      statusCode: 200,
      latencyMs: 84,
    },
  },
];
