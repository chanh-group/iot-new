import {
  index,
  integer,
  jsonb,
  pgTable,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { nodes } from "../nodes/schema";
import { users } from "../users/schema";

export const commandHistory = pgTable(
  "command_history",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    nodeId: uuid("node_id")
      .notNull()
      .references(() => nodes.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    requestId: varchar("request_id", { length: 64 }).notNull(),
    command: jsonb("command").notNull(),
    source: varchar("source", { length: 16 }).$type<"http" | "app">().notNull(),
    status: varchar("status", { length: 16 })
      .$type<"pending" | "published" | "failed" | "applied" | "rejected" | "observed">()
      .notNull(),
    response: jsonb("response"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    respondedAt: timestamp("responded_at", { withTimezone: true }),
  },
  (table) => [
    index("command_history_node_created_idx").on(table.nodeId, table.createdAt),
    uniqueIndex("command_history_node_request_uq").on(table.nodeId, table.requestId),
  ],
);

export const configHistory = pgTable(
  "config_history",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    nodeId: uuid("node_id")
      .notNull()
      .references(() => nodes.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    requestId: varchar("request_id", { length: 64 }).notNull(),
    intervalSec: integer("interval_sec").notNull(),
    status: varchar("status", { length: 16 })
      .$type<"pending" | "published" | "failed" | "applied" | "rejected">()
      .notNull(),
    response: jsonb("response"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    respondedAt: timestamp("responded_at", { withTimezone: true }),
  },
  (table) => [
    index("config_history_node_created_idx").on(table.nodeId, table.createdAt),
    uniqueIndex("config_history_node_request_uq").on(table.nodeId, table.requestId),
  ],
);
