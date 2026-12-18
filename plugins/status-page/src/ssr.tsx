/** @jsxImportSource @openrin/jsx */
import { defineSsrPlugin, type SsrRegistryService } from "@openrin/plugin-kernel/ssr";
import type { RinTheme, ThemeSiteViewModel } from "@openrin/theme-sdk";
import { renderStatusBadgeSvg } from "./lib/badge.ts";
import {
  fetchIncidentDetail,
  fetchIncidentsList,
  fetchMonitorBadgeData,
  fetchStatusOverview,
  type IncidentDetailData,
  type StatusIncidentItem,
  type StatusOverviewData,
} from "./lib/data.ts";
import { getStatusLabels } from "./lib/i18n.ts";
import { renderLivePulseFragment } from "./lib/live-pulse.ts";
import { renderIncidentDetailPage, renderIncidentsListPage } from "./views/IncidentsPages.tsx";
import { renderStatusOverviewPage } from "./views/OverviewPage.tsx";

const INCIDENT_DETAIL_RE = /^\/incidents\/(\d+)$/;
const BADGE_RE = /^\/badge\/([a-z0-9-]+)\.svg$/;

export const statusPageSsrPlugin = defineSsrPlugin({
  id: "status-page",
  inject: { required: ["ssr"] },
  apply(ctx) {
    const ssr = ctx.require("ssr") as SsrRegistryService;

    ctx.onDispose(
      ssr.addNavItem(
        ({ locale }) => ({ label: getStatusLabels(String(locale ?? "en")).navStatus, path: "/" }),
        { order: 0 },
      ),
    );
    ctx.onDispose(
      ssr.addNavItem(
        ({ locale }) => ({
          label: getStatusLabels(String(locale ?? "en")).navIncidents,
          path: "/incidents",
        }),
        { order: 10 },
      ),
    );

    ctx.onDispose(
      ssr.addPage<StatusOverviewData>({
        id: "status-page:home",
        priority: 10,
        mode: "status",
        match: (path) => (path === "/" ? {} : null),
        async load(matchCtx) {
          const data = await fetchStatusOverview(matchCtx.db);
          return { data };
        },
        render({ data, theme, site, render, slots }) {
          return renderStatusOverviewPage({
            data,
            theme: theme as unknown as RinTheme,
            site: site as unknown as ThemeSiteViewModel,
            render,
            slots,
          });
        },
      }),
    );

    ctx.onDispose(
      ssr.addPage<{ list?: StatusIncidentItem[]; detail?: IncidentDetailData }>({
        id: "status-page:incidents",
        priority: 10,
        mode: "incidents",
        match: (path): Record<string, string> | null => {
          if (path === "/incidents") return {};
          const m = path.match(INCIDENT_DETAIL_RE);
          return m ? { id: m[1]! } : null;
        },
        async load(matchCtx, params) {
          if (params.id) {
            const detail = await fetchIncidentDetail(matchCtx.db, Number(params.id));
            if (!detail) return null;
            return { data: { detail } };
          }
          const list = await fetchIncidentsList(matchCtx.db);
          return { data: { list } };
        },
        render({ data, theme, site, render, slots }) {
          const t = theme as unknown as RinTheme;
          const s = site as unknown as ThemeSiteViewModel;
          if (data.detail) {
            return renderIncidentDetailPage({
              detail: data.detail,
              theme: t,
              site: s,
              render,
              slots,
            });
          }
          return renderIncidentsListPage({
            list: data.list ?? [],
            theme: t,
            site: s,
            render,
            slots,
          });
        },
      }),
    );

    ctx.onDispose(
      ssr.addPage<null>({
        id: "status-page:badge",
        priority: 20,
        mode: "badge",
        match: (path) => {
          const m = path.match(BADGE_RE);
          return m ? { slug: m[1]! } : null;
        },
        async load(matchCtx, params) {
          const monitor = await fetchMonitorBadgeData(matchCtx.db, params.slug ?? "");
          if (!monitor) return null;
          const styleParam = matchCtx.url.searchParams.get("style");
          const themeParam = matchCtx.url.searchParams.get("theme");
          return {
            data: null,
            rawResponse: {
              body: renderStatusBadgeSvg({
                ...monitor,
                style: styleParam === "pill" ? "pill" : "flat",
                theme: themeParam === "light" ? "light" : "dark",
              }),
              contentType: "image/svg+xml; charset=utf-8",
              cacheControl: "public, max-age=60, s-maxage=120",
            },
          };
        },
        render: () => null,
      }),
    );

    ctx.onDispose(
      ssr.addLiveFragment("status:pulse", {
        cacheable: true,
        maxAge: 15,
        trustedHtml: true,
        async render({ db, req, url }) {
          return renderLivePulseFragment({ db, req, url });
        },
      }),
    );
  },
});

export default statusPageSsrPlugin;
