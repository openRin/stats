export const INCIDENT_FORM_FIELDS = [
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
    ] as never,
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
    ] as never,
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
  } as never,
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
  } as never,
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
  } as never,
];
