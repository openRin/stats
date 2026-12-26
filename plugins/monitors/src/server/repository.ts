import type { RinD1Database } from "@openrin/contracts";
import { isMissingTableError } from "@openrin/core";
import type { D1ResourceSourceConfig } from "@openrin/edge-core";
import type { MonitorRow } from "./probe.ts";

export const MONITOR_TABLE_SOURCE: D1ResourceSourceConfig = {
  kind: "d1-table",
  table: "status_monitors",
  defaultSort: { field: "id", dir: "asc" },
};

export const MONITOR_SELECT_COLS = [
  "name",
  "slug",
  "url",
  "group_name",
  "method",
  "expected_status",
  "timeout_ms",
  "interval_sec",
  "enabled",
  "status",
  "last_latency_ms",
  "last_checked_at",
] as const;

export const MONITOR_SEARCH_COLS = ["name", "slug", "url", "group_name"] as const;
export const MONITOR_FILTER_COLS = new Set(["status"]);
export const MONITOR_CREATE_COLS = new Set([
  "name",
  "slug",
  "url",
  "group_name",
  "method",
  "expected_status",
  "timeout_ms",
  "interval_sec",
  "enabled",
]);
export const MONITOR_UPDATE_COLS = new Set([
  "name",
  "url",
  "group_name",
  "method",
  "expected_status",
  "timeout_ms",
  "interval_sec",
  "enabled",
]);

function slugifyMonitorName(name: string): string {
  const base = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return base || `monitor-${Math.random().toString(36).slice(2, 8)}`;
}

export async function generateUniqueMonitorSlug(db: RinD1Database, name: string): Promise<string> {
  const base = slugifyMonitorName(name);
  let candidate = base;
  for (let i = 2; i <= 50; i += 1) {
    const existing = await db
      .prepare("SELECT 1 AS found FROM status_monitors WHERE slug = ? LIMIT 1")
      .bind(candidate)
      .first<{ found: number }>();
    if (!existing) return candidate;
    candidate = `${base}-${i}`;
  }
  return `${base}-${Date.now().toString(36)}`;
}

export function normalizeMonitorRow(row: Record<string, unknown>): Record<string, unknown> {
  return {
    ...row,
    enabled: Boolean(row.enabled),
  };
}

type PublicMonitorRow = Pick<
  MonitorRow,
  | "id"
  | "slug"
  | "name"
  | "group_name"
  | "status"
  | "last_latency_ms"
  | "last_status_code"
  | "last_checked_at"
>;

export async function listPublicMonitors(db: RinD1Database) {
  let monitors: PublicMonitorRow[];
  let checksResults: Array<{
    monitor_id: number;
    status: string;
    latency_ms: number;
    checked_at: string;
  }>;
  try {
    const monitorsRes = await db
      .prepare(
        "SELECT id, slug, name, group_name, status, last_latency_ms, last_status_code, last_checked_at FROM status_monitors WHERE enabled = 1 ORDER BY group_name ASC, id ASC",
      )
      .all<PublicMonitorRow>();
    monitors = monitorsRes.results ?? [];
    const checksRes =
      monitors.length > 0
        ? await db
            .prepare(
              "SELECT monitor_id, status, latency_ms, checked_at FROM status_checks ORDER BY id DESC LIMIT 600",
            )
            .all<{ monitor_id: number; status: string; latency_ms: number; checked_at: string }>()
        : { results: [] };
    checksResults = checksRes.results ?? [];
  } catch (err) {
    if (isMissingTableError(err)) return [];
    throw err;
  }

  const checksByMonitor = new Map<
    number,
    Array<{ status: string; latencyMs: number; checkedAt: string }>
  >();
  for (const c of checksResults) {
    const arr = checksByMonitor.get(c.monitor_id) ?? [];
    if (arr.length < 30) {
      arr.push({ status: c.status, latencyMs: c.latency_ms, checkedAt: c.checked_at });
      checksByMonitor.set(c.monitor_id, arr);
    }
  }

  return monitors.map((m) => {
    const recent = (checksByMonitor.get(m.id) ?? []).reverse();
    const okCount = recent.filter((c) => c.status !== "down").length;
    const uptimePct = recent.length > 0 ? Math.round((okCount / recent.length) * 1000) / 10 : 100;
    return {
      id: m.id,
      slug: m.slug,
      name: m.name,
      group_name: m.group_name,
      status: m.status,
      last_latency_ms: m.last_latency_ms,
      last_status_code: m.last_status_code,
      last_checked_at: m.last_checked_at,
      uptimePct,
      recentChecks: recent,
    };
  });
}
