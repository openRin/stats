import { defineServerPlugin } from "@openrin/plugin-kernel/server";

export const adminConsoleServerPlugin = defineServerPlugin({
  id: "admin-console",
  name: "Admin Console",
  description: "Core admin dashboard, general settings, and system notices",
  defaultEnabled: true,
  apply() {},
});

export default adminConsoleServerPlugin;
