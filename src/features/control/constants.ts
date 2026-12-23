export const CONTROL = {
  nodeIdPattern: /^[a-z0-9-]+$/,
  topicPrefix: "iot/nodes/",
  commandsTopic: "/commands",
  configTopic: "/config",
  minRequestIdLength: 1,
  maxRequestIdLength: 64,
  minIntervalSec: 5,
  maxIntervalSec: 30,
  commandNames: ["setFanMode", "setFan", "setLed", "silenceAlarm", "ping", "setAlertThresholds", "setFanMargins"],
  fanModes: ["auto", "manual"],
} as const;

export type CommandName = (typeof CONTROL.commandNames)[number];
export type CommandRequest =
  | { cmd: "setFanMode"; mode: "auto" }
  | { cmd: "setFanMode"; mode: "manual"; on: boolean }
  | { cmd: "setFan" | "setLed"; on: boolean }
  | { cmd: "ping" | "silenceAlarm" }
  | {
      cmd: "setFanMargins";
      fanAhOnGm3: number;
      fanAhKeepGm3: number;
      fanCoolOnC: number;
      fanCoolKeepC: number;
    }
  | {
      cmd: "setAlertThresholds";
      tempHighC: number;
      tempClearC: number;
      humidityHighPct: number;
      humidityClearPct: number;
      gasHighRaw: number;
      gasClearRaw: number;
    };

export interface MqttPublisher {
  publish(topic: string, payload: string, options: { qos: 0; retain: boolean }): Promise<void>;
}
