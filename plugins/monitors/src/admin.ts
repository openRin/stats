import { defineAdminPlugin } from "@openrin/plugin-kernel/admin";
import MonitorOverviewWidget from "./admin/MonitorOverviewWidget.vue";

export const monitorsAdminPlugin = defineAdminPlugin({
  id: "monitors",
  inject: { required: ["admin"] },
  apply(ctx) {
    const admin = ctx.require("admin");
    ctx.onDispose(
      admin.addSlot("dashboard:widgets", {
        id: "monitors-overview",
        component: MonitorOverviewWidget,
        order: 5,
      }),
    );
  },
});

export default monitorsAdminPlugin;
