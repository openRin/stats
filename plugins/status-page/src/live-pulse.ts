import type { RinD1Database } from "@openrin/contracts/lite";
import { isMissingTableError } from "@openrin/core/fast-reader";
import { getStatusLabels } from "./i18n.ts";

export async function renderLivePulseFragment(opts: {
  db?: RinD1Database;
  req: Request;
  url: string;
}): Promise<string> {
  const urlPath = (opts.url || "").toLowerCase();
  const detectedLocale = urlPath.startsWith("/zh-cn")
    ? "zh-CN"
    : urlPath.startsWith("/zh-tw")
      ? "zh-TW"
      : urlPath.startsWith("/ja")
        ? "ja"
        : opts.req.headers.get("accept-language")?.toLowerCase().includes("zh")
          ? "zh-CN"
          : "en";
  const labels = getStatusLabels(detectedLocale);

  if (!opts.db) {
    return `<span class="status-live-dot" data-state="operational"></span><span>${labels.liveActive}</span>`;
  }

  let total = 0;
  let down = 0;
  let activeIncidents = 0;
  try {
    const mon = await opts.db
      .prepare(
        "SELECT COUNT(*) AS total, SUM(CASE WHEN status = 'down' THEN 1 ELSE 0 END) AS down FROM status_monitors WHERE enabled = 1",
      )
      .first<{ total?: number; down?: number }>();
    total = Number(mon?.total ?? 0);
    down = Number(mon?.down ?? 0);
  } catch (err) {
    if (!isMissingTableError(err)) throw err;
  }
  try {
    const inc = await opts.db
      .prepare("SELECT COUNT(*) AS cnt FROM status_incidents WHERE status != 'resolved'")
      .first<{ cnt?: number }>();
    activeIncidents = Number(inc?.cnt ?? 0);
  } catch (err) {
    if (!isMissingTableError(err)) throw err;
  }

  const state = down > 0 || activeIncidents > 0 ? "outage" : "operational";
  const nowUtc = new Date().toISOString().slice(11, 19);
  return `<span class="status-live-dot" data-state="${state}"></span><span>${labels.liveSummary(total - down, total, activeIncidents, nowUtc)}</span>`;
}
