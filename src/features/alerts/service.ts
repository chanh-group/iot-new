import { and, desc, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { userNodeAccess } from "../access/schema";
import { httpError } from "../access/errors";
import { users } from "../users/schema";
import { nodes } from "../nodes/schema";
import { alerts } from "./schema";

type Database = PostgresJsDatabase<any>;
type AlertType = "temp_high" | "humidity_high" | "gas_high" | "sensor_fault" | "sensor_recovered";
type AlertSeverity = "warning" | "error" | "info";

export type ValidatedAlert = {
  nodeId: string;
  alertId: string;
  type: AlertType;
  severity: AlertSeverity;
  uptimeMs: number;
  [key: string]: unknown;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function parseAlertPayload(payload: Uint8Array, topicNodeId: string): ValidatedAlert {
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder().decode(payload));
  } catch {
    throw new Error("invalid alerts JSON");
  }
  if (!isRecord(value)) throw new Error("alerts payload must be an object");

  const { nodeId, alertId, type, severity, uptimeMs } = value;
  if (
    typeof nodeId !== "string" ||
    nodeId !== topicNodeId ||
    !/^[a-z0-9-]+$/.test(nodeId) ||
    typeof alertId !== "string" ||
    alertId.length < 1 ||
    alertId.length > 256 ||
    !Number.isSafeInteger(uptimeMs) ||
    (uptimeMs as number) < 0
  ) {
    throw new Error("invalid alerts payload identity");
  }

  const valid =
    (type === "temp_high" && severity === "warning" && value.metric === "temperatureC") ||
    (type === "humidity_high" && severity === "warning" && value.metric === "humidityPct") ||
    (type === "gas_high" && severity === "warning" && value.metric === "gasRaw") ||
    (type === "sensor_fault" &&
      severity === "error" &&
      (value.sensor === "dht22_in" || value.sensor === "dht22_out") &&
      (value.error === "read_failed" || value.error === "out_of_range")) ||
    (type === "sensor_recovered" &&
      severity === "info" &&
      (value.sensor === "dht22_in" || value.sensor === "dht22_out"));

  if (
    !valid ||
    ((type === "temp_high" || type === "humidity_high" || type === "gas_high") &&
      ![value.value, value.threshold].every(
        (number) => typeof number === "number" && Number.isFinite(number),
      ))
  ) {
    throw new Error("invalid alerts payload");
  }
  return value as ValidatedAlert;
}

export class AlertsService {
  constructor(private readonly db: Database) {}

  async ingest(topicNodeId: string, payload: Uint8Array): Promise<boolean> {
    if (!/^[a-z0-9-]+$/.test(topicNodeId)) throw new Error("invalid alerts topic");
    const parsed = parseAlertPayload(payload, topicNodeId);
    const [node] = await this.db
      .select({ id: nodes.id })
      .from(nodes)
      .where(and(eq(nodes.nodeId, topicNodeId), eq(nodes.isActive, true)))
      .limit(1);
    if (!node) throw new Error(`alert from unknown or inactive node: ${topicNodeId}`);

    const inserted = await this.db
      .insert(alerts)
      .values({
        nodeId: node.id,
        alertId: parsed.alertId,
        type: parsed.type,
        severity: parsed.severity,
        uptimeMs: parsed.uptimeMs,
        payload: parsed,
      })
      .onConflictDoNothing({ target: [alerts.nodeId, alerts.alertId] })
      .returning({ id: alerts.id });
    return inserted.length > 0;
  }

  async listForUser(userId: string, nodeName: string, limit: number) {
    const [access] = await this.db
      .select({ nodeId: nodes.id })
      .from(userNodeAccess)
      .innerJoin(nodes, eq(userNodeAccess.nodeId, nodes.id))
      .innerJoin(users, eq(userNodeAccess.userId, users.id))
      .where(
        and(
          eq(users.id, userId),
          eq(users.isActive, true),
          eq(nodes.nodeId, nodeName),
          eq(nodes.isActive, true),
        ),
      )
      .limit(1);
    if (!access) httpError("FORBIDDEN");

    return this.db
      .select({
        id: alerts.id,
        alertId: alerts.alertId,
        type: alerts.type,
        severity: alerts.severity,
        payload: alerts.payload,
        receivedAt: alerts.receivedAt,
      })
      .from(alerts)
      .innerJoin(nodes, eq(alerts.nodeId, nodes.id))
      .where(and(eq(nodes.id, access.nodeId), eq(nodes.isActive, true)))
      .orderBy(desc(alerts.receivedAt))
      .limit(limit);
  }
}
