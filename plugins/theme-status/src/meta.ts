import type { ThemeMetadata, ThemeSettingsSchema } from "@openrin/contracts/lite";

export const themeStatusSettingsSchema: ThemeSettingsSchema = [
  {
    key: "brandTagline",
    label: "Header Tagline",
    description: "Optional subtitle displayed under the site name in the top bar.",
    type: "text",
    defaultValue: "",
    i18n: {
      en: {
        label: "Header Tagline",
        description: "Optional subtitle displayed under the site name in the top bar.",
      },
      "zh-CN": {
        label: "顶栏副标题",
        description: "显示在顶栏站点名称下方的简短说明，留空则隐藏。",
      },
      "zh-TW": {
        label: "頂欄副標題",
        description: "顯示在頂欄站點名稱下方的簡短說明，留空則隱藏。",
      },
      ja: {
        label: "ヘッダーサブタイトル",
        description: "上部バーのサイト名の下に表示する補足テキスト（空欄で非表示）。",
      },
    },
  },
  {
    key: "showLatency",
    label: "Show Latency Metrics",
    description: "Display the latest response latency (ms) next to each monitor.",
    type: "boolean",
    defaultValue: true,
    i18n: {
      en: {
        label: "Show Latency Metrics",
        description: "Display the latest response latency (ms) next to each monitor.",
      },
      "zh-CN": {
        label: "显示响应延迟",
        description: "在状态页监控列表中展示每个监控目标的最新毫秒级延迟。",
      },
      "zh-TW": {
        label: "顯示回應延遲",
        description: "在狀態頁監控清單中顯示每個監控目標的最新毫秒級延遲。",
      },
      ja: {
        label: "レイテンシを表示",
        description: "各監視ターゲットの最新応答時間（ms）をステータスページに表示します。",
      },
    },
  },
  {
    key: "compactMode",
    label: "Compact Layout",
    description: "Tighten header and card spacing for dense operational wallboards.",
    type: "boolean",
    defaultValue: false,
    i18n: {
      en: {
        label: "Compact Layout",
        description: "Tighten header and card spacing for dense operational wallboards.",
      },
      "zh-CN": {
        label: "紧凑视图",
        description: "缩小顶栏与卡片间距，适合大屏监控墙或密集展示。",
      },
      "zh-TW": {
        label: "緊湊檢視",
        description: "縮小頂欄與卡片間距，適合大螢幕監控牆或密集展示。",
      },
      ja: {
        label: "コンパクト表示",
        description: "ヘッダーやカードの余白を詰め、監視ウォールボード向けに密度を高めます。",
      },
    },
  },
  {
    key: "footerText",
    label: "Custom Footer Text",
    description: "Replace the default footer credit with your own operational notice.",
    type: "text",
    defaultValue: "",
    i18n: {
      en: {
        label: "Custom Footer Text",
        description: "Replace the default footer credit with your own operational notice.",
      },
      "zh-CN": {
        label: "自定义页脚文案",
        description: "替换默认的页脚版权信息或运维说明，留空则显示默认文案。",
      },
      "zh-TW": {
        label: "自訂頁尾文案",
        description: "取代預設的頁尾版權資訊或維運說明，留空則顯示預設文案。",
      },
      ja: {
        label: "カスタムフッターテキスト",
        description: "デフォルトのフッター表記を独自の運用メッセージに置き換えます。",
      },
    },
  },
];

export const themeStatusMeta: ThemeMetadata = {
  id: "status",
  name: "Edge Status",
  version: "1.0.0",
  description:
    "Clean operational status theme with minimal top bar, high-contrast status cards, and dark mode.",
  i18n: {
    "zh-CN": {
      name: "Edge Status",
      description: "专为服务监控与状态页设计的极简运维主题，支持暗色模式与紧凑视图。",
    },
    "zh-TW": {
      name: "Edge Status",
      description: "專為服務監控與狀態頁設計的極簡維運主題，支援深色模式與緊湊檢視。",
    },
    ja: {
      name: "Edge Status",
      description:
        "サービス監視とステータスページ向けのクリーンな運用テーマ（ダークモード・コンパクト表示対応）。",
    },
  },
  author: "Rin",
  settingsSchema: themeStatusSettingsSchema,
};

export default themeStatusMeta;
