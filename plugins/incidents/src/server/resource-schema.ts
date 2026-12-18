import type { ResourceColumnSpec, ResourceFilterSpec } from "@openrin/edge-core/resources";
import type { PluginConfigSchema } from "@openrin/plugin-kernel/schema";

export const INCIDENT_COLUMNS: readonly ResourceColumnSpec[] = [
  {
    key: "title",
    label: "Title",
    searchable: true,
    sortable: true,
    i18n: { en: "Title", "zh-CN": "标题", "zh-TW": "標題", ja: "タイトル" },
    role: "title",
  },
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
  },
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
  },
  {
    key: "summary",
    label: "Summary",
    searchable: true,
    i18n: { en: "Summary", "zh-CN": "摘要", "zh-TW": "摘要", ja: "概要" },
    role: "subtitle",
  },
  {
    key: "source",
    label: "Source",
    i18n: { en: "Source", "zh-CN": "来源", "zh-TW": "來源", ja: "発生元" },
    role: "meta",
    valueLabels: {
      manual: { en: "Manual", "zh-CN": "手动创建", "zh-TW": "手動建立", ja: "手動" },
      monitor: { en: "Monitor", "zh-CN": "自动拨测", "zh-TW": "自動撥測", ja: "監視アラート" },
      email: { en: "Email", "zh-CN": "告警邮件", "zh-TW": "告警郵件", ja: "メール" },
      mcp: { en: "MCP", "zh-CN": "MCP 工具", "zh-TW": "MCP 工具", ja: "MCP" },
    },
  },
  {
    key: "monitor_slug",
    label: "Monitor",
    i18n: { en: "Monitor", "zh-CN": "关联监控", "zh-TW": "關聯監控", ja: "対象監視" },
    role: "meta",
  },
  {
    key: "started_at",
    label: "Started",
    type: "date",
    i18n: { en: "Started", "zh-CN": "开始时间", "zh-TW": "開始時間", ja: "発生日時" },
    role: "meta",
  },
];

export const INCIDENT_FILTERS: readonly ResourceFilterSpec[] = [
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
  },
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
  },
];

export const INCIDENT_FORM_FIELDS: PluginConfigSchema = [
  {
    key: "title",
    label: "Title",
    type: "string",
    required: true,
    i18n: {
      en: { label: "Title", placeholder: "API latency spike" },
      "zh-CN": { label: "标题", placeholder: "接口响应超时" },
      "zh-TW": { label: "標題", placeholder: "介面回應逾時" },
      ja: { label: "タイトル", placeholder: "API レイテンシ上昇" },
    },
  },
  {
    key: "severity",
    label: "Severity",
    type: "select",
    defaultValue: "major",
    i18n: {
      en: { label: "Severity" },
      "zh-CN": { label: "严重程度" },
      "zh-TW": { label: "嚴重程度" },
      ja: { label: "重要度" },
    },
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
  },
  {
    key: "status",
    label: "Status",
    type: "select",
    defaultValue: "investigating",
    i18n: {
      en: { label: "Status" },
      "zh-CN": { label: "当前状态" },
      "zh-TW": { label: "目前狀態" },
      ja: { label: "ステータス" },
    },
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
  },
  {
    key: "summary",
    label: "Summary",
    type: "textarea",
    i18n: {
      en: { label: "Summary", placeholder: "Describe impact and current progress…" },
      "zh-CN": { label: "事件描述", placeholder: "描述故障影响范围与当前进展…" },
      "zh-TW": { label: "事件描述", placeholder: "描述故障影響範圍與目前進展…" },
      ja: { label: "概要", placeholder: "影響範囲と対応状況を記入…" },
    },
  },
  {
    key: "monitor_slug",
    label: "Monitor Slug",
    type: "string",
    section: "advanced",
    i18n: {
      en: { label: "Linked Monitor Slug" },
      "zh-CN": { label: "关联监控标识" },
      "zh-TW": { label: "關聯監控識別碼" },
      ja: { label: "関連監視スラッグ" },
    },
  },
  {
    key: "source",
    label: "Source",
    type: "string",
    defaultValue: "manual",
    section: "advanced",
    i18n: {
      en: { label: "Source" },
      "zh-CN": { label: "事件来源" },
      "zh-TW": { label: "事件來源" },
      ja: { label: "発生元" },
    },
  },
  {
    key: "reporter_email",
    label: "Reporter Email",
    type: "string",
    section: "advanced",
    i18n: {
      en: { label: "Reporter Email" },
      "zh-CN": { label: "报告人邮箱" },
      "zh-TW": { label: "回報者信箱" },
      ja: { label: "報告者メール" },
    },
  },
];
