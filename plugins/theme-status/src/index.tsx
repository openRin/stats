import { buildLocalizedPath } from "@openrin/i18n/routing";
import type { SsrNode } from "@openrin/jsx";
import {
  defineTheme,
  type NotFoundPageViewModel,
  type ThemeLayoutProps,
  type ThemePageProps,
} from "@openrin/theme-sdk";
import { Column, Text } from "@openrin/ui/ssr";
import { StatusLayout } from "./Layout.tsx";
import { themeStatusMeta, themeStatusSettingsSchema } from "./meta.ts";

export { StatusLayout };

export function StatusNotFound({
  model,
  slots,
  render,
}: ThemePageProps<NotFoundPageViewModel>): SsrNode {
  const { site } = model;
  return (
    <StatusLayout
      site={site}
      render={render}
      headerActions={slots.headerActions}
      title={site.t("entry.notFoundTitle")}
    >
      <div class="status-notfound">
        <Column gap={3} align="center">
          <div class="status-notfound-code">404</div>
          <Text as="h1" size="xl" weight="bold">
            {site.t("entry.notFoundTitle")}
          </Text>
          <Text as="p" size="sm" tone="muted">
            {site.t("entry.notFoundDesc")}
          </Text>
          <a
            href={buildLocalizedPath("/", site.locale, site.defaultLocale)}
            class="status-pill-btn"
          >
            {site.t("entry.backHome")}
          </a>
        </Column>
      </div>
    </StatusLayout>
  );
}

function StatusFallbackPage({
  model,
  slots,
  render,
}: ThemePageProps<{ site: ThemeLayoutProps["site"] }>): SsrNode {
  return (
    <StatusNotFound
      model={{ site: model.site, path: render.pathname }}
      slots={slots}
      render={render}
    />
  );
}

export const themeStatus = defineTheme({
  ...themeStatusMeta,
  assets: {
    stylesheets: ["status"],
  },
  Layout: StatusLayout,
  pages: {
    Home: StatusFallbackPage,
    Entry: StatusFallbackPage,
    Archive: StatusFallbackPage,
    NotFound: StatusNotFound,
  },
});

export { themeStatusMeta, themeStatusSettingsSchema };
export default themeStatus;
