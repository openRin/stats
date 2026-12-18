import { defineRinAppConfig } from "@openrin/cli";

export default defineRinAppConfig({
  adminTitle: "Edge Status Admin",
  plugins: [
    "@openrin/plugin-admin-console",
    "@openrin/plugin-auth",
    "@openrin/plugin-renderer-jsx",
    "@openrin/plugin-themes",
    "@openrin/plugin-notifications",
    "@openrin/plugin-modules",
    "@openrin/plugin-mcp",
    "plugins/theme-status",
    "plugins/monitors",
    "plugins/incidents",
    "plugins/status-page",
  ],
  lockedPlugins: ["admin-console", "auth", "renderer-jsx", "modules", "monitors", "status-page"],
});
