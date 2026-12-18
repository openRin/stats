/** @jsxImportSource @openrin/jsx */

import { buildLocalizedPath } from "@openrin/i18n/routing";
import type { RinTheme, ThemeSiteViewModel } from "@openrin/theme-sdk";
import { Column, Container, Icon, Row, Text } from "@openrin/ui/ssr";
import { ArrowLeft, Clock } from "lucide";
import type { IncidentDetailData, StatusIncidentItem } from "../lib/data.ts";
import { getStatusLabels } from "../lib/i18n.ts";
import { renderIncidentSummaryCard, renderStatusBadge } from "./shared.tsx";

export function renderIncidentDetailPage(opts: {
  detail: IncidentDetailData;
  theme: RinTheme;
  site: ThemeSiteViewModel;
  render: unknown;
  slots: { headerActions?: unknown };
}) {
  const { detail, theme, site: s, render, slots } = opts;
  const labels = getStatusLabels(s.locale);
  const Layout = theme.Layout;
  const { incident, updates } = detail;
  const incidentsHref = buildLocalizedPath("/incidents", s.locale, s.defaultLocale);
  const localizedSource = labels.sourceMap[incident.source] ?? incident.source;

  return (
    <Layout
      site={s}
      render={render as never}
      headerActions={slots.headerActions as never}
      title={incident.title}
    >
      <Container>
        <div class="status-shell">
          <a class="status-back-link" href={incidentsHref}>
            <Icon icon={ArrowLeft} size={14} />
            <span>{labels.allIncidents}</span>
          </a>
          <Column gap={2}>
            <Row gap={2} align="center" wrap>
              {renderStatusBadge(incident.severity, labels)}
              {renderStatusBadge(incident.status, labels)}
              <Text size="xs" tone="muted">
                {labels.sourcePrefix}: {localizedSource}
              </Text>
            </Row>
            <Text as="h1" size="xl" weight="bold">
              {incident.title}
            </Text>
            {incident.summary ? <Text tone="muted">{incident.summary}</Text> : null}
          </Column>
          <section class="status-timeline">
            {updates.map((u) => (
              <div key={u.id} class="status-timeline-item">
                <Row gap={2} align="center">
                  <Icon icon={Clock} size={14} />
                  {renderStatusBadge(u.status, labels)}
                  <Text size="xs" tone="muted">
                    {u.createdAt}
                  </Text>
                </Row>
                <Text size="sm">{u.message}</Text>
              </div>
            ))}
          </section>
        </div>
      </Container>
    </Layout>
  );
}

export function renderIncidentsListPage(opts: {
  list: StatusIncidentItem[];
  theme: RinTheme;
  site: ThemeSiteViewModel;
  render: unknown;
  slots: { headerActions?: unknown };
}) {
  const { list, theme, site: s, render, slots } = opts;
  const labels = getStatusLabels(s.locale);
  const Layout = theme.Layout;

  return (
    <Layout
      site={s}
      render={render as never}
      headerActions={slots.headerActions as never}
      title={labels.navIncidents}
    >
      <Container>
        <div class="status-shell">
          <Text as="h1" size="xl" weight="bold">
            {labels.incidentHistory}
          </Text>
          {list.length > 0 ? (
            <Column gap={3}>{list.map((inc) => renderIncidentSummaryCard(inc, labels, s))}</Column>
          ) : (
            <Text tone="muted">{labels.noIncidents}</Text>
          )}
        </div>
      </Container>
    </Layout>
  );
}
