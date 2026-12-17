import type { RinD1Database } from "@openrin/contracts";
import type { ServerEnv } from "@openrin/server";
import { Router } from "@openrin/server";
import { listPublicMonitors } from "./repository.ts";

export function createPublicMonitorRoutes() {
  const app = new Router<ServerEnv>();
  app.get("/", async (c) => {
    const items = await listPublicMonitors(c.get("rawDb") as unknown as RinD1Database);
    c.header("Cache-Control", "public, max-age=15, s-maxage=30, stale-while-revalidate=60");
    return c.json({ items });
  });
  return app;
}
