import { Elysia, status, t } from "elysia";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { requireUser, type Authenticator } from "../access/auth";
import { TELEMETRY } from "./constants";
import { TelemetryService } from "./service";

const telemetryResponse = t.Object({
  id: t.String(),
  nodeId: t.String(),
  seq: t.Number(),
  uptimeMs: t.Number(),
  temperatureC: t.Number(),
  humidityPct: t.Number(),
  indoorAbsoluteHumidityGm3: t.Nullable(t.Number()),
  outdoorTemperatureC: t.Nullable(t.Number()),
  outdoorHumidityPct: t.Nullable(t.Number()),
  outdoorAbsoluteHumidityGm3: t.Nullable(t.Number()),
  fanOn: t.Boolean(),
  fanMode: t.Nullable(t.String()),
  fanStatus: t.Nullable(t.String()),
  ledOn: t.Boolean(),
  buzzerOn: t.Boolean(),
  alertActive: t.Boolean(),
  gasRaw: t.Nullable(t.Integer({ minimum: 0, maximum: 4095 })),
  gasWarmup: t.Nullable(t.Boolean()),
  gasAlertActive: t.Nullable(t.Boolean()),
  intervalSec: t.Number(),
  receivedAt: t.Date(),
});

export function createTelemetryRouter(dependencies: {
  db: PostgresJsDatabase<any>;
  auth: Authenticator;
}) {
  const service = new TelemetryService(dependencies.db);

  return new Elysia({ name: "telemetry", prefix: "/nodes" })
    .get(
      "/:nodeId/telemetry/latest",
      async ({ request, params }) => {
        const principal = await requireUser(dependencies.auth, request);
        const record = await service.latestForUser(principal.id, params.nodeId);
        return record ?? new Response("null", { headers: { "content-type": "application/json" } });
      },
      {
        params: t.Object({ nodeId: t.String({ pattern: "^[a-z0-9-]+$" }) }),
        response: { 200: t.Nullable(telemetryResponse) },
      },
    )
    .get(
      "/:nodeId/telemetry",
      async ({ request, params, query }) => {
        const principal = await requireUser(dependencies.auth, request);
        const from = new Date(query.from);
        const to = new Date(query.to);
        const limit = query.limit === undefined ? TELEMETRY.defaultQueryLimit : Number(query.limit);
        if (
          !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(query.from) ||
          !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(query.to) ||
          !Number.isFinite(from.getTime()) ||
          !Number.isFinite(to.getTime()) ||
          !Number.isInteger(limit) ||
          limit < 1 ||
          limit > TELEMETRY.maxQueryLimit ||
          (query.order !== undefined && query.order !== "latest")
        ) {
          return status(400, { error: "INVALID_TELEMETRY_QUERY" });
        }
        try {
          return await service.queryForUser(principal.id, params.nodeId, from, to, limit, query.order === "latest");
        } catch (error) {
          if (error instanceof RangeError) {
            return status(400, { error: "INVALID_TELEMETRY_RANGE" });
          }
          throw error;
        }
      },
      {
        params: t.Object({ nodeId: t.String({ pattern: "^[a-z0-9-]+$" }) }),
        query: t.Object({ from: t.String(), to: t.String(), limit: t.Optional(t.String()), order: t.Optional(t.String()) }),
        response: {
          400: t.Object({ error: t.String() }),
          200: t.Array(telemetryResponse),
        },
      },
    );
}
