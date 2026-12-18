import { buildLocalizedPath } from "@openrin/i18n/routing";
import { InlineScript, type SsrNode } from "@openrin/jsx";
import type { ThemeLayoutProps } from "@openrin/theme-sdk";
import { RinImage } from "@openrin/ui/ssr";
import { STATUS_THEME_LABELS } from "./labels.ts";
import { BODY_THEME_SCRIPT, HEAD_THEME_SCRIPT } from "./theme-script.ts";

function inferFaviconMimeType(href: string): string | undefined {
  const clean = href.split(/[?#]/, 1)[0]?.toLowerCase() ?? "";
  if (clean.endsWith(".webp")) return "image/webp";
  if (clean.endsWith(".png")) return "image/png";
  if (clean.endsWith(".svg")) return "image/svg+xml";
  if (clean.endsWith(".ico")) return "image/x-icon";
  return undefined;
}

type StatusRenderContext = ThemeLayoutProps["render"] & {
  pageBanner?: SsrNode;
  pageBeforeMain?: SsrNode;
  pageSidebarLeft?: SsrNode;
  pageSidebarRight?: SsrNode;
  pageAfterMain?: SsrNode;
  footerExtra?: SsrNode;
};

export function StatusLayout({
  site,
  render: rawRender,
  headerActions,
  title,
  description,
  children,
}: ThemeLayoutProps): SsrNode {
  const render = rawRender as StatusRenderContext;
  const hasSidebarLeft = Boolean(render.pageSidebarLeft);
  const hasSidebarRight = Boolean(render.pageSidebarRight);
  const hasSidebars = hasSidebarLeft || hasSidebarRight;
  const mainBody: SsrNode =
    render.pageBeforeMain || render.pageAfterMain ? (
      <>
        {render.pageBeforeMain ? (
          <div class="rin-slot-before-main">{render.pageBeforeMain}</div>
        ) : null}
        {children}
        {render.pageAfterMain ? (
          <div class="rin-slot-after-main">{render.pageAfterMain}</div>
        ) : null}
      </>
    ) : (
      (children ?? null)
    );
  const labels = STATUS_THEME_LABELS[site.locale] ?? STATUS_THEME_LABELS.en;
  const pageTitle = title ? `${title} - ${site.siteName}` : site.siteName;
  const pageDesc = description || site.siteDescription;
  const faviconHref = site.siteFavicon?.trim() || "";
  const brandLogoHref = site.siteAvatar?.trim() || faviconHref;
  const canonicalUrl = `${render.origin}${render.pathname}`;
  const tagline = String(site.themeSettings.brandTagline ?? "").trim();
  const compactMode = Boolean(site.themeSettings.compactMode);
  const customFooter = String(site.themeSettings.footerText ?? "").trim();
  const homeHref = buildLocalizedPath("/", site.locale, site.defaultLocale);

  return (
    <html
      lang={site.locale}
      class={compactMode ? "theme-status is-compact" : "theme-status"}
      data-color-mode="light"
      data-color-preference="auto"
    >
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        {faviconHref ? (
          <link rel="icon" href={faviconHref} type={inferFaviconMimeType(faviconHref)} />
        ) : (
          <link rel="icon" href="data:," />
        )}
        <title>{pageTitle}</title>
        <meta name="description" content={pageDesc} />
        <link rel="canonical" href={canonicalUrl} />
        <meta property="og:site_name" content={site.siteName} />
        <meta property="og:title" content={pageTitle} />
        <meta property="og:description" content={pageDesc} />
        <meta property="og:type" content="website" />
        <meta property="og:url" content={canonicalUrl} />
        {site.localeLinks.map((link) => (
          <link rel="alternate" hreflang={link.locale} href={`${render.origin}${link.href}`} />
        ))}
        {render.headAssets}
        <InlineScript code={HEAD_THEME_SCRIPT} />
        {render.headExtra}
      </head>
      <body class="status-theme-body">
        <a href="#main" class="sr-only status-skip-link">
          {labels.skipToContent}
        </a>

        <header class="status-topbar">
          <div class="status-topbar-inner">
            <a href={homeHref} class="status-brand">
              {brandLogoHref ? (
                <RinImage
                  src={brandLogoHref}
                  alt={site.siteName}
                  size={brandLogoHref.startsWith("/blob/_site/") ? "full" : "xs"}
                  loading="eager"
                  class="status-brand-logo"
                />
              ) : null}
              <span class="status-brand-text">
                <span class="status-brand-name">{site.siteName}</span>
                {tagline ? <span class="status-brand-tagline">{tagline}</span> : null}
              </span>
            </a>

            <div class="status-topbar-right">
              {site.navItems.length > 0 ? (
                <nav class="status-nav" aria-label={labels.primaryNavLabel}>
                  {site.navItems.map((item) => (
                    <a
                      href={item.href}
                      class="status-nav-link"
                      aria-current={item.active ? "page" : undefined}
                      target={item.external ? "_blank" : undefined}
                      rel={item.external ? "noopener noreferrer" : undefined}
                    >
                      {item.label}
                    </a>
                  ))}
                </nav>
              ) : null}

              {headerActions ? <div class="status-header-actions">{headerActions}</div> : null}
            </div>
          </div>
        </header>

        {render.pageBanner ? (
          <div class="rin-slot-banner status-slot-banner">{render.pageBanner}</div>
        ) : null}

        <main
          id="main"
          class={hasSidebars ? "status-main status-main--slotted" : "status-main"}
          tabindex={-1}
        >
          {hasSidebars ? (
            <div
              class="rin-slot-layout status-slot-layout"
              data-has-left={hasSidebarLeft ? "true" : undefined}
              data-has-right={hasSidebarRight ? "true" : undefined}
            >
              {hasSidebarLeft ? (
                <aside class="rin-slot-sidebar rin-slot-sidebar--left">
                  {render.pageSidebarLeft}
                </aside>
              ) : null}
              <div class="rin-slot-main">{mainBody}</div>
              {hasSidebarRight ? (
                <aside class="rin-slot-sidebar rin-slot-sidebar--right">
                  {render.pageSidebarRight}
                </aside>
              ) : null}
            </div>
          ) : (
            mainBody
          )}
        </main>

        <footer class="status-footer">
          <div class="status-footer-inner">
            <span>{customFooter || labels.poweredBy}</span>
            {render.footerExtra ? (
              <div class="rin-slot-footer-extra">{render.footerExtra}</div>
            ) : null}
          </div>
        </footer>

        <InlineScript code={BODY_THEME_SCRIPT} />
        {render.bodyEndAssets}
        {render.bodyEndExtra}
      </body>
    </html>
  );
}
