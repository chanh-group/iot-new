import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { AlertsService } from "./service";

const ALERT_TOPIC = /^iot\/nodes\/(?<nodeId>[a-z0-9-]+)\/alerts$/;

export async function handleAlertMessage(
  db: PostgresJsDatabase<any>,
  topic: string,
  payload: Uint8Array,
): Promise<void> {
  const nodeId = ALERT_TOPIC.exec(topic)?.groups?.nodeId;
  if (!nodeId) {
    process.stderr.write(`Rejected alert message with invalid topic: ${topic}\n`);
    return;
  }

  try {
    const inserted = await new AlertsService(db).ingest(nodeId, payload);
    process.stdout.write(
      `${inserted ? "Stored" : "Ignored duplicate"} alert from node ${nodeId}\n`,
    );
  } catch (error) {
    process.stderr.write(`Failed to ingest alert for ${nodeId}: ${String(error)}\n`);
  }
}
