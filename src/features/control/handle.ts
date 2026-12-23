import { Elysia, status, t } from "elysia";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { requireUser, type Authenticator } from "../access/auth";
import { CONTROL, type MqttPublisher } from "./constants";
import { ControlService, validFanMargins, validThresholds } from "./service";

const commandBody = t.Union([
  t.Object({ cmd: t.Literal("setFanMode"), mode: t.Literal("auto") }),
  t.Object({ cmd: t.Literal("setFanMode"), mode: t.Literal("manual"), on: t.Boolean() }),
  t.Object({ cmd: t.Literal("setFan"), on: t.Boolean() }),
  t.Object({ cmd: t.Literal("setLed"), on: t.Boolean() }),
  t.Object({ cmd: t.Literal("silenceAlarm") }),
  t.Object({ cmd: t.Literal("ping") }),
  t.Object({
    cmd: t.Literal("setFanMargins"),
    fanAhOnGm3: t.Number({ minimum: 0, maximum: 20 }),
    fanAhKeepGm3: t.Number({ minimum: 0, maximum: 20 }),
    fanCoolOnC: t.Number({ minimum: 0, maximum: 20 }),
    fanCoolKeepC: t.Number({ minimum: 0, maximum: 20 }),
  }),
  t.Object({
    cmd: t.Literal("setAlertThresholds"),
    tempHighC: t.Number({ minimum: 0, maximum: 100 }),
    tempClearC: t.Number({ minimum: 0, maximum: 100 }),
    humidityHighPct: t.Number({ minimum: 0, maximum: 100 }),
    humidityClearPct: t.Number({ minimum: 0, maximum: 100 }),
    gasHighRaw: t.Integer({ minimum: 0, maximum: 4095 }),
    gasClearRaw: t.Integer({ minimum: 0, maximum: 4095 }),
  }),
]);

export function createControlRouter(dependencies: {
  db: PostgresJsDatabase<any>;
  auth: Authenticator;
  mqtt: MqttPublisher;
}) {
  const service = new ControlService(dependencies.db, dependencies.mqtt);
  const params = t.Object({
    nodeId: t.String({ minLength: 1, maxLength: 128, pattern: "^[a-z0-9-]+$" }),
  });

  return new Elysia({ name: "control", prefix: "/nodes" })
    .post(
      "/:nodeId/commands",
      async ({ request, params, body, set }) => {
        const principal = await requireUser(dependencies.auth, request);
        if (body.cmd === "setAlertThresholds" && !validThresholds(body)) {
          throw status(422, { error: "INVALID_THRESHOLDS" });
        }
        if (body.cmd === "setFanMargins" && !validFanMargins(body)) {
          throw status(422, { error: "INVALID_FAN_MARGINS" });
        }
        set.status = 202;
        return service.sendCommand(principal.id, params.nodeId, body);
      },
      { params, body: commandBody },
    )
    .get(
      "/:nodeId/commands/:requestId",
      async ({ request, params }) => {
        const principal = await requireUser(dependencies.auth, request);
        return service.getCommand(principal.id, params.nodeId, params.requestId);
      },
      { params: t.Object({ ...params.properties, requestId: t.String({ minLength: 1, maxLength: 64 }) }) },
    )
    .get(
      "/:nodeId/config/:requestId",
      async ({ request, params }) => {
        const principal = await requireUser(dependencies.auth, request);
        return service.getConfig(principal.id, params.nodeId, params.requestId);
      },
      { params: t.Object({ ...params.properties, requestId: t.String({ minLength: 1, maxLength: 64 }) }) },
    )
    .post(
      "/:nodeId/config",
      async ({ request, params, body, set }) => {
        const principal = await requireUser(dependencies.auth, request);
        set.status = 202;
        return service.sendConfig(principal.id, params.nodeId, body.intervalSec);
      },
      {
        params,
        body: t.Object({
          intervalSec: t.Integer({
            minimum: CONTROL.minIntervalSec,
            maximum: CONTROL.maxIntervalSec,
          }),
        }),
      },
    );
}
