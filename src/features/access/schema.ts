import { index, pgTable, primaryKey, timestamp, uuid } from "drizzle-orm/pg-core";
import { nodes } from "../nodes/schema";
import { users } from "../users/schema";

export const userNodeAccess = pgTable(
  "user_node_access",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    nodeId: uuid("node_id")
      .notNull()
      .references(() => nodes.id, { onDelete: "cascade" }),
    grantedAt: timestamp("granted_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.nodeId] }),
    index("user_node_access_node_id_idx").on(table.nodeId),
  ],
);

export type UserNodeAccessEntity = typeof userNodeAccess.$inferSelect;
