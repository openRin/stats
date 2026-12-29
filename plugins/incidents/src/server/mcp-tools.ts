import type { RinD1Database } from "@openrin/contracts";
import { isMissingTableError } from "@openrin/core";
import type { SettingsService } from "@openrin/plugin-kernel/server";
import { isD1ReadOnlyOrQuotaError } from "../../../monitors/src/server/d1-errors.ts";
import {
  type IncidentRow,
  openIncident,
  PUBLIC_INCIDENT_COLUMNS,
  resolveIncidentById,
} from "./repository.ts";

interface McpRegistryLike {
  registerTool: (tool: {
    name: string;
    description: string;
    inputSchema: Record<string, unknown>;
    mutating: boolean;
    anyPermissions?: string[];
    execute: (
      args: Record<string, unknown>,
      execCtx: { rawDb: RinD1Database },
    ) => Promise<{ data: unknown; mutated?: boolean; isError?: boolean }>;
  }) => () => void;
}

export function registerIncidentMcpTools(opts: {
  mcp: McpRegistryLike;
  onDispose: (disposer: () => void) => void;
  rawDb: RinD1Database;
  settingsSvc: SettingsService;
  emitIncidentOpened: (inc: IncidentRow) => Promise<void>;
  emitIncidentResolved: (inc: IncidentRow) => Promise<void>;
}) {
  const { mcp, onDispose, rawDb, settingsSvc, emitIncidentOpened, emitIncidentResolved } = opts;
  onDispose(
    mcp.registerTool({
      name: "list_incidents",
      description: "List recent service incidents and their current status.",
      inputSchema: { type: "object", properties: {} },
      mutating: false,
      async execute(_args, execCtx) {
        try {
          const res = await execCtx.rawDb
            .prepare(
              `SELECT ${PUBLIC_INCIDENT_COLUMNS} FROM status_incidents ORDER BY started_at DESC, id DESC LIMIT 50`,
            )
            .all();
          return { data: { items: res.results ?? [] } };
        } catch (err) {
          if (isMissingTableError(err)) {
            return { data: { items: [] } };
          }
          if (isD1ReadOnlyOrQuotaError(err)) {
            console.warn(
              "[mcp:list_incidents] Returning empty list due to D1 read-only/quota:",
              err,
            );
            return { data: { items: [] } };
          }
          throw err;
        }
      },
    }),
  );
  onDispose(
    mcp.registerTool({
      name: "create_incident",
      description: "Open a new incident manually.",
      inputSchema: {
        type: "object",
        properties: {
          title: { type: "string" },
          severity: { type: "string", enum: ["critical", "major", "minor"] },
          summary: { type: "string" },
          monitorSlug: { type: "string" },
        },
        required: ["title"],
      },
      mutating: true,
      anyPermissions: ["site:manage"],
      async execute(args) {
        const title = String(args.title ?? "").trim();
        if (!title) return { data: { error: "Title is required" }, isError: true };
        const severity = String(args.severity ?? "major");
        const summary = String(args.summary ?? title);
        const monitorSlug =
          typeof args.monitorSlug === "string" && args.monitorSlug.trim()
            ? args.monitorSlug.trim()
            : null;
        const opened = await openIncident(rawDb, {
          title,
          severity,
          source: "mcp",
          monitorSlug,
          summary,
          message: "Opened via MCP tool.",
        });
        await settingsSvc.bumpCacheEpoch();
        await emitIncidentOpened(opened);
        return { data: opened, mutated: true };
      },
    }),
  );
  onDispose(
    mcp.registerTool({
      name: "resolve_incident",
      description: "Resolve an active incident by ID.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "integer" },
          message: { type: "string" },
        },
        required: ["id"],
      },
      mutating: true,
      anyPermissions: ["site:manage"],
      async execute(args) {
        const id = Number(args.id);
        const msg = String(args.message ?? "Resolved via MCP tool.").trim();
        const resolved = await resolveIncidentById(rawDb, id, msg);
        if (!resolved) {
          return { data: { error: `Active incident #${id} not found` }, isError: true };
        }
        await settingsSvc.bumpCacheEpoch();
        await emitIncidentResolved(resolved);
        return { data: resolved, mutated: true };
      },
    }),
  );
}
