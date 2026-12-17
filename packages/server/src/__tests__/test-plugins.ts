import type { ServerPluginDefinition } from "@openrin/plugin-kernel/server";
import adminConsoleServerPlugin from "../../../../plugins/admin-console/src/server.ts";
import alertWebhooksServerPlugin from "../../../../plugins/alert-webhooks/src/server.ts";
import authServerPlugin from "../../../../plugins/auth/src/server.ts";
import incidentsServerPlugin from "../../../../plugins/incidents/src/server.ts";
import mcpServerPlugin from "../../../../plugins/mcp/src/server.ts";
import monitorsServerPlugin from "../../../../plugins/monitors/src/server.ts";
import type { RinEnv } from "../env.ts";
import type { RegisteredServerPluginEntry } from "../plugin-host.ts";
import { handleQueue } from "../runtime.ts";

function toEntry(plugin: ServerPluginDefinition): RegisteredServerPluginEntry {
  return {
    id: plugin.id,
    defaultEnabled: plugin.defaultEnabled ?? true,
    manifest: {
      id: plugin.id,
      name: plugin.name ?? plugin.id,
      description: plugin.description ?? "",
      defaultEnabled: plugin.defaultEnabled ?? true,
      slots: [],
      community: false,
    },
    ...(plugin.migrations ? { migrations: plugin.migrations } : {}),
    load: () => plugin,
  };
}

export const TEST_BUILTIN_PLUGINS: readonly RegisteredServerPluginEntry[] = [
  adminConsoleServerPlugin,
  authServerPlugin,
  mcpServerPlugin,
  monitorsServerPlugin,
  incidentsServerPlugin,
  alertWebhooksServerPlugin,
].map(toEntry);

export interface MockTaskQueue {
  messages: Array<{ body: unknown; attempts: number; ack: () => void; retry: () => void }>;
  binding: Queue<unknown>;
}

export function createMockTaskQueue(): MockTaskQueue {
  const messages: MockTaskQueue["messages"] = [];
  const binding = {
    async send(body: unknown) {
      messages.push({ body, attempts: 1, ack() {}, retry() {} });
    },
    async sendBatch(items: Iterable<MessageSendRequest<unknown>>) {
      for (const it of items) {
        messages.push({ body: it.body, attempts: 1, ack() {}, retry() {} });
      }
    },
  } as unknown as Queue<unknown>;
  return { messages, binding };
}

export async function drainMockTaskQueue(queue: MockTaskQueue, env: RinEnv) {
  let lastResult: { invalidated: boolean } = { invalidated: false };
  while (queue.messages.length > 0) {
    const batch = queue.messages.splice(0, queue.messages.length);
    lastResult = await handleQueue(
      { messages: batch } as unknown as MessageBatch<unknown>,
      env,
      {} as ExecutionContext,
      TEST_BUILTIN_PLUGINS,
    );
  }
  return lastResult;
}
