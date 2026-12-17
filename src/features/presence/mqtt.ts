import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { PRESENCE } from "./constants";
import { PresenceService } from "./service";

export function createPresenceMqttHandler(db: PostgresJsDatabase<any>) {
  const service = new PresenceService(db);

  return (topic: string, payload: Uint8Array, packet: { retain?: boolean }) => {
    const match = /^iot\/nodes\/(?<nodeId>[a-z0-9-]+)\/presence$/.exec(topic);
    const nodeId = match?.groups?.nodeId;
    if (!nodeId || !PRESENCE.nodeIdPattern.test(nodeId)) {
      process.stderr.write(`Rejected presence message with invalid topic: ${topic}\n`);
      return;
    }

    void service.ingest(nodeId, payload, packet.retain === true).catch((error: unknown) => {
      process.stderr.write(`Failed to ingest presence for ${nodeId}: ${String(error)}\n`);
    });
  };
}
