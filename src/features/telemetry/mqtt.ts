import mqtt from "mqtt";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { handleAlertMessage } from "../alerts/mqtt";
import { ControlService } from "../control/service";
import { createPresenceMqttHandler } from "../presence/mqtt";
import { TELEMETRY, TELEMETRY_MQTT } from "./constants";
import { TelemetryService } from "./service";

export function startTelemetryMqtt(db: PostgresJsDatabase<any>) {
  const { url, username, password } = TELEMETRY_MQTT;
  if (!url) throw new Error("MQTT_URL must be configured");
  const client = mqtt.connect(url, { username, password, queueQoSZero: false });
  const publisher = {
    async publish(topic: string, payload: string, options: { qos: 0; retain: boolean }) {
      if (!client.connected) throw new Error("MQTT broker is disconnected");
      await client.publishAsync(topic, payload, options);
    },
  };
  const telemetry = new TelemetryService(db);
  const control = new ControlService(db, publisher);
  const presence = createPresenceMqttHandler(db);
  const filters = [TELEMETRY.topicFilter, "iot/nodes/+/alerts", "iot/nodes/+/presence", "iot/nodes/+/commands", "iot/nodes/+/responses"];
  client.on("connect", () => {
    client.subscribe(filters, { qos: 0 }, (error) => {
      if (error) console.error("MQTT subscribe failed:", error.message);
    });
  });
  client.on("error", (error) => console.error("MQTT error:", error.message));
  client.on("message", (topic, payload, packet) => {
    const match = /^iot\/nodes\/([a-z0-9-]+)\/(telemetry|alerts|presence|commands|responses)$/.exec(topic);
    if (!match) return;
    const [, nodeId, kind] = match;
    if (kind === "presence") return presence(topic, payload, packet);
    if (kind === "alerts") return void handleAlertMessage(db, topic, payload);
    const operation = kind === "telemetry" ? telemetry.ingest(nodeId, payload) : kind === "commands" ? control.observeCommand(nodeId, payload) : control.ingestResponse(nodeId, payload);
    void operation.catch((error: unknown) => console.error(`MQTT ${kind} ${nodeId}:`, error));
  });
  return { client, publisher };
}
