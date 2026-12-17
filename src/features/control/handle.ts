import { Elysia, t } from "elysia";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { requireUser, type Authenticator } from "../access/auth";
import { CONTROL, type MqttPublisher } from "./constants";
import { ControlService } from "./service";

const commandBody = t.Union([
  t.Object({ cmd: t.Literal("setFanMode"), mode: t.Literal("auto") }),
  t.Object({ cmd: t.Literal("setFanMode"), mode: t.Literal("manual"), on: t.Boolean() }),
  t.Object({ cmd: t.Literal("setFan"), on: t.Boolean() }),
  t.Object({ cmd: t.Literal("setLed"), on: t.Boolean() }),
  t.Object({ cmd: t.Literal("ping") }),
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
        set.status = 202;
        return service.sendCommand(principal.id, params.nodeId, body);
      },
      { params, body: commandBody },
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
