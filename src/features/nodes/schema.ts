import { sql } from "drizzle-orm";
import { boolean, check, pgTable, text, timestamp, uuid, varchar } from "drizzle-orm/pg-core";

export const nodes = pgTable(
  "nodes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    nodeId: varchar("node_id", { length: 128 }).notNull().unique(),
    name: varchar("name", { length: 128 }).notNull().unique(),
    description: text("description"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [check("nodes_node_id_format", sql`${table.nodeId} ~ '^[a-z0-9-]+$'`)],
);

export type NodeEntity = typeof nodes.$inferSelect;
export type NewNodeEntity = typeof nodes.$inferInsert;
