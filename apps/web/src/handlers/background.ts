import type { InboundEmailMessage } from "@openrin/plugin-kernel/server";
import type { RinEnv } from "@openrin/server";
import {
  handleEmail as serverHandleEmail,
  handleQueue as serverHandleQueue,
  handleScheduled as serverHandleScheduled,
} from "@openrin/server/runtime";
import { API_AOT_DISPATCH } from "../generated/api-dispatch.ts";
import { BUNDLED_SERVER_PLUGINS, FORCED_MODULE_IDS } from "../generated/server-plugins.ts";
import { invalidateEdgeEpoch } from "../lib/edge-cache.ts";
import { invalidateIsolateCaches } from "../lib/isolate-cache.ts";

export async function handleQueue(
  batch: MessageBatch<unknown>,
  env: RinEnv,
  ctx: ExecutionContext,
): Promise<void> {
  const result = await serverHandleQueue(
    batch,
    env,
    ctx,
    BUNDLED_SERVER_PLUGINS,
    FORCED_MODULE_IDS,
    undefined,
    API_AOT_DISPATCH,
  );
  if (result.invalidated) {
    invalidateIsolateCaches();
    if (env.SITE_ORIGIN) {
      await invalidateEdgeEpoch(env.SITE_ORIGIN);
    }
  }
}

export async function handleScheduled(
  controller: ScheduledController,
  env: RinEnv,
  ctx: ExecutionContext,
): Promise<void> {
  const result = await serverHandleScheduled(
    controller,
    env,
    ctx,
    BUNDLED_SERVER_PLUGINS,
    FORCED_MODULE_IDS,
  );
  if (result.invalidated) {
    invalidateIsolateCaches();
    if (env.SITE_ORIGIN) {
      await invalidateEdgeEpoch(env.SITE_ORIGIN);
    }
  }
}

export async function handleEmail(
  message: InboundEmailMessage,
  env: RinEnv,
  ctx: ExecutionContext,
): Promise<void> {
  await serverHandleEmail(message, env, ctx, BUNDLED_SERVER_PLUGINS, FORCED_MODULE_IDS);
}
