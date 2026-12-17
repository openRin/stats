import type { RinEnv } from "@openrin/server";
import { dispatchWorkerRoutes } from "./lib/router.ts";
import { ROUTES } from "./worker-routes.ts";

async function ensurePrimaryD1Env(env: RinEnv): Promise<RinEnv> {
  if (env && typeof env === "object" && env.DB) {
    return env;
  }
  const { normalizePrimaryD1Env } = await import("@openrin/server/bindings");
  return normalizePrimaryD1Env(env);
}

export default {
  async fetch(request: Request, env: RinEnv, ctx?: ExecutionContext): Promise<Response> {
    const resolvedEnv = await ensurePrimaryD1Env(env);
    const url = new URL(request.url);

    return dispatchWorkerRoutes(ROUTES, {
      request,
      url,
      pathname: url.pathname,
      env: resolvedEnv,
      ctx,
    });
  },

  async scheduled(controller: ScheduledController, env: RinEnv, ctx: ExecutionContext) {
    const resolvedEnv = await ensurePrimaryD1Env(env);
    const { handleScheduled } = await import("./handlers/background.ts");
    return handleScheduled(controller, resolvedEnv, ctx);
  },

  async queue(batch: MessageBatch<unknown>, env: RinEnv, ctx: ExecutionContext) {
    const resolvedEnv = await ensurePrimaryD1Env(env);
    const { handleQueue } = await import("./handlers/background.ts");
    return handleQueue(batch, resolvedEnv, ctx);
  },

  async email(message: ForwardableEmailMessage, env: RinEnv, ctx: ExecutionContext) {
    const resolvedEnv = await ensurePrimaryD1Env(env);
    const { handleEmail } = await import("./handlers/background.ts");
    return handleEmail(message, resolvedEnv, ctx);
  },
} satisfies ExportedHandler<RinEnv>;
