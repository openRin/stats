import type { SupportedLocale } from "@openrin/contracts";

export const STATUS_THEME_LABELS: Record<
  SupportedLocale,
  {
    skipToContent: string;
    autoMode: string;
    lightMode: string;
    darkMode: string;
    poweredBy: string;
  }
> = {
  en: {
    skipToContent: "Skip to content",
    autoMode: "System",
    lightMode: "Light",
    darkMode: "Dark",
    poweredBy: "Powered by Rin Edge Status",
  },
  "zh-CN": {
    skipToContent: "跳到正文",
    autoMode: "跟随系统",
    lightMode: "浅色",
    darkMode: "深色",
    poweredBy: "由 Rin Edge Status 驱动",
  },
  "zh-TW": {
    skipToContent: "跳至主要內容",
    autoMode: "跟隨系統",
    lightMode: "淺色",
    darkMode: "深色",
    poweredBy: "由 Rin Edge Status 驅動",
  },
  ja: {
    skipToContent: "本文へスキップ",
    autoMode: "システム",
    lightMode: "ライト",
    darkMode: "ダーク",
    poweredBy: "Powered by Rin Edge Status",
  },
};
