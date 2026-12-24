import type { RinD1Database } from "@openrin/contracts";
import type { D1ResourceSourceConfig } from "@openrin/edge-core";

export interface IncidentRow {
  id: number;
  title: string;
  severity: string;
  status: string;
  source: string;
  monitor_slug: string | null;
  summary: string;
  reporter_email: string | null;
  started_at: string;
  resolved_at: string | null;
}

export type PublicIncidentRow = Omit<IncidentRow, "reporter_email"> & {
  created_at?: string;
  updated_at?: string;
};

export const PUBLIC_INCIDENT_COLUMNS =
  "id, title, severity, status, source, monitor_slug, summary, started_at, resolved_at, created_at, updated_at";

export const INCIDENT_TABLE_SOURCE: D1ResourceSourceConfig = {
  kind: "d1-table",
  table: "status_incidents",
  defaultSort: { field: "id", dir: "desc" },
};

export const INCIDENT_SELECT_COLS = [
  "title",
  "severity",
  "status",
  "summary",
  "source",
  "monitor_slug",
  "reporter_email",
  "started_at",
  "resolved_at",
] as const;

export const INCIDENT_SEARCH_COLS = ["title", "summary", "monitor_slug"] as const;
export const INCIDENT_FILTER_COLS = new Set(["status", "severity"]);
export const INCIDENT_CREATE_COLS = new Set([
  "title",
  "severity",
  "status",
  "summary",
  "source",
  "monitor_slug",
  "reporter_email",
  "started_at",
  "resolved_at",
  "created_at",
  "updated_at",
]);
export const INCIDENT_UPDATE_COLS = new Set([
  "title",
  "severity",
  "status",
  "summary",
  "source",
  "monitor_slug",
  "reporter_email",
  "resolved_at",
  "updated_at",
]);

export async function openIncident(
  db: RinD1Database,
  input: {
    title: string;
    severity: string;
    source: string;
    monitorSlug?: string | null;
    summary: string;
    reporterEmail?: string | null;
    message: string;
  },
): Promise<IncidentRow> {
  const nowIso = new Date().toISOString();
  const inserted = await db
    .prepare(
      "INSERT INTO status_incidents (title, severity, status, source, monitor_slug, summary, reporter_email, started_at, created_at, updated_at) VALUES (?, ?, 'investigating', ?, ?, ?, ?, ?, ?, ?) RETURNING *",
    )
    .bind(
      input.title,
      input.severity,
      input.source,
      input.monitorSlug ?? null,
      input.summary,
      input.reporterEmail ?? null,
      nowIso,
      nowIso,
      nowIso,
    )
    .first<IncidentRow>();

  if (inserted) {
    await db
      .prepare(
        "INSERT INTO status_incident_updates (incident_id, status, message, created_at) VALUES (?, 'investigating', ?, ?)",
      )
      .bind(inserted.id, input.message, nowIso)
      .run();
  }
  return inserted!;
}

export async function resolveIncidentById(
  db: RinD1Database,
  incidentId: number,
  message: string,
): Promise<IncidentRow | null> {
  const nowIso = new Date().toISOString();
  const updated = await db
    .prepare(
      "UPDATE status_incidents SET status = 'resolved', resolved_at = COALESCE(resolved_at, ?), updated_at = ? WHERE id = ? AND status != 'resolved' RETURNING *",
    )
    .bind(nowIso, nowIso, incidentId)
    .first<IncidentRow>();
  if (!updated) return null;
  await db
    .prepare(
      "INSERT INTO status_incident_updates (incident_id, status, message, created_at) VALUES (?, 'resolved', ?, ?)",
    )
    .bind(updated.id, message, nowIso)
    .run();
  return updated;
}
