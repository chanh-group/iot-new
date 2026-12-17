import {
  bigint,
  index,
  jsonb,
  pgTable,
  timestamp,
  unique,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { nodes } from "../nodes/schema";

export const alerts = pgTable(
  "alerts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    nodeId: uuid("node_id")
      .notNull()
      .references(() => nodes.id, { onDelete: "cascade" }),
    alertId: varchar("alert_id", { length: 256 }).notNull(),
    type: varchar("type", { length: 32 }).notNull(),
    severity: varchar("severity", { length: 16 }).notNull(),
    uptimeMs: bigint("uptime_ms", { mode: "number" }).notNull(),
    payload: jsonb("payload").notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("alerts_node_alert_id_unique").on(table.nodeId, table.alertId),
    index("alerts_node_received_at_idx").on(table.nodeId, table.receivedAt),
  ],
);

export type AlertEntity = typeof alerts.$inferSelect;
