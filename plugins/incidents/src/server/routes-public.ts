import type { RinD1Database } from "@openrin/contracts";
import { isMissingTableError } from "@openrin/core";
import type { ServerEnv } from "@openrin/server";
import { Router } from "@openrin/server";
import { PUBLIC_INCIDENT_COLUMNS, type PublicIncidentRow } from "./repository.ts";

export function createPublicIncidentRoutes() {
  const app = new Router<ServerEnv>();
  app.get("/", async (c) => {
    const db = c.get("rawDb") as unknown as RinD1Database;
    try {
      const res = await db
        .prepare(
          `SELECT ${PUBLIC_INCIDENT_COLUMNS} FROM status_incidents ORDER BY started_at DESC, id DESC LIMIT 50`,
        )
        .all<PublicIncidentRow>();
      c.header("Cache-Control", "public, max-age=15, s-maxage=30, stale-while-revalidate=60");
      return c.json({ items: res.results ?? [] });
    } catch (err) {
      if (isMissingTableError(err)) {
        return c.json({ items: [] });
      }
      throw err;
    }
  });
  app.get("/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) {
      return c.json({ error: { code: "BAD_REQUEST", message: "Invalid incident id" } }, 400);
    }
    const db = c.get("rawDb") as unknown as RinD1Database;
    try {
      const incident = await db
        .prepare(`SELECT ${PUBLIC_INCIDENT_COLUMNS} FROM status_incidents WHERE id = ? LIMIT 1`)
        .bind(id)
        .first<PublicIncidentRow>();
      if (!incident) {
        return c.json({ error: { code: "NOT_FOUND", message: "Incident not found" } }, 404);
      }
      const updates = await db
        .prepare(
          "SELECT id, incident_id, status, message, created_at FROM status_incident_updates WHERE incident_id = ? ORDER BY id ASC",
        )
        .bind(id)
        .all();
      return c.json({ incident, updates: updates.results ?? [] });
    } catch (err) {
      if (isMissingTableError(err)) {
        return c.json({ error: { code: "NOT_FOUND", message: "Incident not found" } }, 404);
      }
      throw err;
    }
  });
  return app;
}
