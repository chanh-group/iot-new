export const CONTROL = {
  nodeIdPattern: /^[a-z0-9-]+$/,
  topicPrefix: "iot/nodes/",
  commandsTopic: "/commands",
  configTopic: "/config",
  minRequestIdLength: 1,
  maxRequestIdLength: 64,
  minIntervalSec: 5,
  maxIntervalSec: 30,
  commandNames: ["setFanMode", "setFan", "setLed", "ping"],
  fanModes: ["auto", "manual"],
} as const;

export type CommandName = (typeof CONTROL.commandNames)[number];
export type CommandRequest =
  | { cmd: "setFanMode"; mode: "auto" }
  | { cmd: "setFanMode"; mode: "manual"; on: boolean }
  | { cmd: "setFan" | "setLed"; on: boolean }
  | { cmd: "ping" };

export interface MqttPublisher {
  publish(topic: string, payload: string, options: { qos: 0; retain: boolean }): Promise<void>;
}
