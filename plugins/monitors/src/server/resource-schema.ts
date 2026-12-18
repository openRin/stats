import type { PluginConfigSchema } from "@openrin/plugin-kernel/schema";

export const MONITOR_FORM_FIELDS: PluginConfigSchema = [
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
  },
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
  },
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
  },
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
  },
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
  },
];
