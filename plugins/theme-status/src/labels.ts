import type { SupportedLocale } from "@openrin/contracts";

export const STATUS_THEME_LABELS: Record<
  SupportedLocale,
  {
    skipToContent: string;
    primaryNavLabel: string;
    poweredBy: string;
  }
> = {
  en: {
    skipToContent: "Skip to content",
    primaryNavLabel: "Primary navigation",
    poweredBy: "Powered by Rin Edge Status",
  },
  "zh-CN": {
    skipToContent: "跳到正文",
    primaryNavLabel: "主导航",
    poweredBy: "由 Rin Edge Status 驱动",
  },
  "zh-TW": {
    skipToContent: "跳至主要內容",
    primaryNavLabel: "主導覽",
    poweredBy: "由 Rin Edge Status 驅動",
  },
  ja: {
    skipToContent: "本文へスキップ",
    primaryNavLabel: "メインナビゲーション",
    poweredBy: "Powered by Rin Edge Status",
  },
};
