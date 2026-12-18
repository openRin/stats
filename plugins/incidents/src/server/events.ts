import type { SupportedLocale } from "@openrin/contracts";
import type {
  NotificationEventDefinition,
  NotificationEventTemplate,
} from "@openrin/plugin-kernel/server";

const INCIDENT_OPENED_TEMPLATES: Record<SupportedLocale, NotificationEventTemplate> = {
  en: {
    subject: "[{{siteName}}] Incident opened: {{title}}",
    body: "Incident: {{title}}\nSummary: {{content}}\nStatus: {{status}}\nTime: {{timestamp}}",
  },
  "zh-CN": {
    subject: "[{{siteName}}] 故障事件开启：{{title}}",
    body: "故障事件：{{title}}\n摘要：{{content}}\n状态：{{status}}\n时间：{{timestamp}}",
  },
  "zh-TW": {
    subject: "[{{siteName}}] 故障事件開啟：{{title}}",
    body: "故障事件：{{title}}\n摘要：{{content}}\n狀態：{{status}}\n時間：{{timestamp}}",
  },
  ja: {
    subject: "[{{siteName}}] インシデント発生：{{title}}",
    body: "インシデント：{{title}}\n概要：{{content}}\nステータス：{{status}}\n時刻：{{timestamp}}",
  },
};

const INCIDENT_RESOLVED_TEMPLATES: Record<SupportedLocale, NotificationEventTemplate> = {
  en: {
    subject: "[{{siteName}}] Incident resolved: {{title}}",
    body: "Incident resolved: {{title}}\nSummary: {{content}}\nTime: {{timestamp}}",
  },
  "zh-CN": {
    subject: "[{{siteName}}] 故障事件已恢复：{{title}}",
    body: "已恢复事件：{{title}}\n摘要：{{content}}\n时间：{{timestamp}}",
  },
  "zh-TW": {
    subject: "[{{siteName}}] 故障事件已恢復：{{title}}",
    body: "已恢復事件：{{title}}\n摘要：{{content}}\n時間：{{timestamp}}",
  },
  ja: {
    subject: "[{{siteName}}] インシデント解決：{{title}}",
    body: "解決済みインシデント：{{title}}\n概要：{{content}}\n時刻：{{timestamp}}",
  },
};

export const INCIDENT_NOTIFICATION_EVENTS: readonly NotificationEventDefinition[] = [
  {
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
      "timestamp",
    ],
    defaultTemplate: INCIDENT_OPENED_TEMPLATES.en,
    defaultTemplates: INCIDENT_OPENED_TEMPLATES,
    samplePayload: {
      title: "Main API is down",
      summary: "HTTP 503 returned from edge probe",
      severity: "critical",
      source: "monitor",
      monitorSlug: "main-api",
      status: "investigating",
    },
  },
  {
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
      "timestamp",
    ],
    defaultTemplate: INCIDENT_RESOLVED_TEMPLATES.en,
    defaultTemplates: INCIDENT_RESOLVED_TEMPLATES,
    samplePayload: {
      title: "Main API is down",
      summary: "Service recovered and latency normalized",
      severity: "critical",
      source: "monitor",
      monitorSlug: "main-api",
      status: "resolved",
    },
  },
];
