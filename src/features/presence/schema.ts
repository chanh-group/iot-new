import { boolean, index, integer, pgTable, timestamp, uuid, varchar } from "drizzle-orm/pg-core";
import { nodes } from "../nodes/schema";

export const nodePresence = pgTable(
  "node_presence",
  {
    nodeId: uuid("node_id")
      .primaryKey()
      .references(() => nodes.id, { onDelete: "cascade" }),
    online: boolean("online").notNull(),
    retained: boolean("retained").notNull(),
    intervalSec: integer("interval_sec"),
    fanMode: varchar("fan_mode", { length: 16 }),
    ip: varchar("ip", { length: 45 }),
    firmware: varchar("firmware", { length: 128 }),
    uptimeMs: integer("uptime_ms"),
    reason: varchar("reason", { length: 64 }),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("node_presence_received_at_idx").on(table.receivedAt)],
);

export type NodePresenceEntity = typeof nodePresence.$inferSelect;
