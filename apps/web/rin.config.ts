import type { ThemeMetadata } from "@openrin/contracts/lite";
import type { RinTheme } from "@openrin/theme-sdk";
import {
  BUNDLED_THEME_METADATA_LIST,
  FORCED_MODULE_IDS,
  loadBundledTheme,
} from "./src/generated/ssr-plugins.ts";

export { FORCED_MODULE_IDS };

export const THEME_METADATA_LIST: readonly ThemeMetadata[] = [...BUNDLED_THEME_METADATA_LIST];

export async function loadActiveTheme(activeThemeId: string): Promise<RinTheme> {
  const bundledTheme = await loadBundledTheme(activeThemeId);
  if (bundledTheme) {
    return bundledTheme;
  }

  if (BUNDLED_THEME_METADATA_LIST[0]) {
    const fallbackTheme = await loadBundledTheme(BUNDLED_THEME_METADATA_LIST[0].id);
    if (fallbackTheme) {
      return fallbackTheme;
    }
  }

  throw new Error(`No bundled theme found for "${activeThemeId}"`);
}
