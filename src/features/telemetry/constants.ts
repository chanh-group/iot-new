export const TELEMETRY = {
  topicPrefix: "iot/nodes/",
  topicSuffix: "/telemetry",
  topicFilter: "iot/nodes/+/telemetry",
  nodeIdPattern: /^[a-z0-9-]+$/,
  minIntervalSec: 5,
  maxIntervalSec: 30,
  retentionMonths: 6,
  defaultQueryLimit: 100,
  maxQueryLimit: 1000,
  fanModes: ["auto", "manual"],
  fanStatuses: [
    "idle",
    "on_humidity",
    "on_temperature",
    "blocked_outdoor_humid",
    "blocked_outdoor_warm",
    "blocked_sensor_fault",
    "on_manual",
    "off_manual",
  ],
} as const;

export const TELEMETRY_MQTT = {
  url: process.env.MQTT_URL,
  username: process.env.MQTT_USERNAME,
  password: process.env.MQTT_PASSWORD,
} as const;
