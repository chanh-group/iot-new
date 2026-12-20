import {
  bigint,
  boolean,
  index,
  integer,
  pgTable,
  real,
  timestamp,
  text,
  uuid,
} from "drizzle-orm/pg-core";
import { nodes } from "../nodes/schema";

export const telemetry = pgTable(
  "telemetry",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    nodeId: uuid("node_id")
      .notNull()
      .references(() => nodes.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    uptimeMs: bigint("uptime_ms", { mode: "number" }).notNull(),
    temperatureC: real("temperature_c").notNull(),
    humidityPct: real("humidity_pct").notNull(),
    indoorAbsoluteHumidityGm3: real("indoor_absolute_humidity_gm3"),
    outdoorTemperatureC: real("outdoor_temperature_c"),
    outdoorHumidityPct: real("outdoor_humidity_pct"),
    outdoorAbsoluteHumidityGm3: real("outdoor_absolute_humidity_gm3"),
    fanOn: boolean("fan_on").notNull(),
    fanMode: text("fan_mode"),
    fanStatus: text("fan_status"),
    ledOn: boolean("led_on").notNull(),
    buzzerOn: boolean("buzzer_on").notNull(),
    alertActive: boolean("alert_active").notNull(),
    gasRaw: integer("gas_raw"),
    gasWarmup: boolean("gas_warmup"),
    gasAlertActive: boolean("gas_alert_active"),
    intervalSec: integer("interval_sec").notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("telemetry_node_received_at_idx").on(table.nodeId, table.receivedAt)],
);

export type TelemetryEntity = typeof telemetry.$inferSelect;
