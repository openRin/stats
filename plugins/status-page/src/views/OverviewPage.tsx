/** @jsxImportSource @openrin/jsx */

import type { RinTheme, ThemeSiteViewModel } from "@openrin/theme-sdk";
import { Column, Container, Icon, Row, Text } from "@openrin/ui/ssr";
import { Activity, AlertTriangle, CheckCircle2 } from "lucide";
import type { StatusOverviewData } from "../lib/data.ts";
import { getStatusLabels, type StatusPageLabels } from "../lib/i18n.ts";
import { renderIncidentSummaryCard, renderStatusBadge } from "./shared.tsx";

function overallLabel(overall: StatusOverviewData["overall"], labels: StatusPageLabels): string {
  if (overall === "operational") return labels.overallOperational;
  if (overall === "degraded") return labels.overallDegraded;
  if (overall === "outage") return labels.overallOutage;
  return labels.overallEmpty;
}

export function renderStatusOverviewPage(opts: {
  data: StatusOverviewData;
  theme: RinTheme;
  site: ThemeSiteViewModel;
  render: unknown;
  slots: { headerActions?: unknown };
}) {
  const { data, theme, site: s, render, slots } = opts;
  const labels = getStatusLabels(s.locale);
  const showLatency = s.themeSettings.showLatency !== false;
  const Layout = theme.Layout;
  const grouped = new Map<string, typeof data.monitors>();
  for (const m of data.monitors) {
    const list = grouped.get(m.groupName) ?? [];
    list.push(m);
    grouped.set(m.groupName, list);
  }

  return (
    <Layout
      site={s}
      render={render as never}
      headerActions={slots.headerActions as never}
      title={s.siteName || labels.serviceStatusTitle}
    >
      <Container>
        <div class="status-shell">
          <section class="status-banner" data-state={data.overall}>
            <Row gap={3} align="center">
              <Icon
                icon={
                  data.overall === "operational"
                    ? CheckCircle2
                    : data.overall === "empty"
                      ? Activity
                      : AlertTriangle
                }
                size={20}
              />
              <Column gap={1}>
                <Text as="h1" size="lg" weight="bold">
                  {overallLabel(data.overall, labels)}
                </Text>
                <Text size="xs" tone="muted">
                  {s.siteDescription || labels.defaultSubtitle}
                </Text>
              </Column>
            </Row>
            <div class="status-live-bar" data-cf-live="status:pulse">
              <span class="status-live-dot" data-state={data.overall} />
              <span>{labels.monitoredServices(data.monitors.length)}</span>
            </div>
          </section>

          {data.activeIncidents.length > 0 ? (
            <Column gap={3}>
              <Text as="h2" size="md" weight="semibold">
                {labels.activeIncidents}
              </Text>
              {data.activeIncidents.map((inc) => renderIncidentSummaryCard(inc, labels, s))}
            </Column>
          ) : null}

          {data.monitors.length === 0 ? (
            <section class="status-empty-card">
              <Text weight="semibold">{labels.noMonitorsTitle}</Text>
              <Text size="sm" tone="muted">
                {labels.noMonitorsDesc}
              </Text>
              {s.embeddedAdminEnabled ? (
                <a class="status-back-link" href="/admin/resources/monitors/targets">
                  {labels.openMonitorsConsole}
                </a>
              ) : null}
            </section>
          ) : null}

          {[...grouped.entries()].map(([groupName, monitors]) => (
            <section key={groupName} class="status-group-card">
              <Text as="h2" size="sm" weight="semibold" tone="muted">
                {groupName}
              </Text>
              {monitors.map((m) => {
                const padded = Array.from({ length: 30 }, (_, idx) => {
                  const offset = 30 - m.recentChecks.length;
                  return idx >= offset ? m.recentChecks[idx - offset] : null;
                });
                return (
                  <div key={m.id} class="status-monitor-row">
                    <div class="status-monitor-head">
                      <Row gap={2} align="center">
                        <Text weight="semibold">{m.name}</Text>
                        <a class="status-badge-link" href={`/badge/${m.slug}.svg`}>
                          {labels.badgeLabel}
                        </a>
                      </Row>
                      <div class="status-monitor-meta">
                        <span>{labels.uptimeLabel(m.uptimePct)}</span>
                        {showLatency && m.lastLatencyMs !== null ? (
                          <span>{m.lastLatencyMs} ms</span>
                        ) : null}
                        {renderStatusBadge(m.status, labels)}
                      </div>
                    </div>
                    <div
                      class="status-bars"
                      role="img"
                      aria-label={labels.recentChecksAria(m.name)}
                    >
                      {padded.map((check, i) => (
                        <span
                          key={i}
                          class="status-bar"
                          data-state={check?.status ?? "empty"}
                          title={
                            check
                              ? `${labels.statusMap[check.status] ?? check.status} · ${check.latencyMs}ms · ${check.checkedAt}`
                              : labels.noSample
                          }
                        />
                      ))}
                    </div>
                  </div>
                );
              })}
            </section>
          ))}

          {data.recentIncidents.length > 0 ? (
            <Column gap={3}>
              <Text as="h2" size="md" weight="semibold">
                {labels.recentResolvedIncidents}
              </Text>
              {data.recentIncidents.map((inc) => renderIncidentSummaryCard(inc, labels, s))}
            </Column>
          ) : null}
        </div>
      </Container>
    </Layout>
  );
}
