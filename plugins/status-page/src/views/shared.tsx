/** @jsxImportSource @openrin/theme-sdk */
import { Badge, Row, Text } from "@openrin/theme-sdk";
import type { StatusIncidentItem } from "../data.ts";
import type { StatusPageLabels } from "../i18n.ts";

function statusTone(status: string): "success" | "warning" | "muted" {
  if (status === "operational" || status === "resolved") return "success";
  if (
    status === "degraded" ||
    status === "identified" ||
    status === "minor" ||
    status === "down" ||
    status === "investigating" ||
    status === "critical" ||
    status === "major"
  ) {
    return "warning";
  }
  return "muted";
}

function isDangerStatus(status: string): boolean {
  return status === "down" || status === "investigating" || status === "critical";
}

export function renderStatusBadge(status: string, labels: StatusPageLabels) {
  return (
    <Badge
      tone={statusTone(status)}
      class={isDangerStatus(status) ? "status-badge-danger" : undefined}
    >
      {labels.statusMap[status] ?? status}
    </Badge>
  );
}

export function renderIncidentSummaryCard(inc: StatusIncidentItem, labels: StatusPageLabels) {
  return (
    <article key={inc.id} class="status-incident-card">
      <Row gap={2} align="center" justify="between" wrap>
        <a class="status-incident-link" href={`/incidents/${inc.id}`}>
          {inc.title}
        </a>
        <Row gap={2} align="center">
          {renderStatusBadge(inc.severity, labels)}
          {renderStatusBadge(inc.status, labels)}
        </Row>
      </Row>
      {inc.summary ? (
        <Text size="sm" tone="muted">
          {inc.summary}
        </Text>
      ) : null}
      <Text size="xs" tone="muted">
        {labels.startedPrefix} {inc.startedAt}
        {inc.resolvedAt ? ` · ${labels.resolvedPrefix} ${inc.resolvedAt}` : ""}
      </Text>
    </article>
  );
}
