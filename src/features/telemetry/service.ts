import { and, asc, desc, eq, gte, lt } from "drizzle-orm";
import { httpError } from "../access/errors";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { userNodeAccess } from "../access/schema";
import { users } from "../users/schema";
import { nodes } from "../nodes/schema";
import { TELEMETRY } from "./constants";
import { telemetry } from "./schema";

type Database = PostgresJsDatabase<any>;

export interface TelemetryPayload {
  nodeId: string;
  seq: number;
  uptimeMs: number;
  temperatureC: number;
  humidityPct: number;
  indoorAbsoluteHumidityGm3: number;
  outdoorTemperatureC: number | null;
  outdoorHumidityPct: number | null;
  outdoorAbsoluteHumidityGm3: number | null;
  fanOn: boolean;
  fanMode: (typeof TELEMETRY.fanModes)[number];
  fanStatus: (typeof TELEMETRY.fanStatuses)[number];
  ledOn: boolean;
  buzzerOn: boolean;
  alertActive: boolean;
  gasRaw: number | null;
  gasWarmup: boolean | null;
  gasAlertActive: boolean | null;
  intervalSec: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

export function parseTelemetryPayload(payload: Uint8Array, topicNodeId: string): TelemetryPayload {
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder().decode(payload));
  } catch {
    throw new Error("invalid telemetry JSON");
  }
  if (!isRecord(value)) throw new Error("telemetry payload must be an object");

  const {
    nodeId,
    seq,
    uptimeMs,
    temperatureC,
    humidityPct,
    indoorAbsoluteHumidityGm3,
    outdoorTemperatureC,
    outdoorHumidityPct,
    outdoorAbsoluteHumidityGm3,
    fanOn,
    fanMode,
    fanStatus,
    ledOn,
    buzzerOn,
    alertActive,
    gasRaw,
    gasWarmup,
    gasAlertActive,
    intervalSec,
  } = value;
  const outdoors = [outdoorTemperatureC, outdoorHumidityPct, outdoorAbsoluteHumidityGm3];
  const outdoorsPresent = outdoors.filter((field) => field !== undefined).length;
  const outdoorValuesValid =
    outdoorsPresent === 0 ||
    (outdoorsPresent === 3 &&
      isFiniteNumber(outdoorTemperatureC) &&
      outdoorTemperatureC >= -40 &&
      outdoorTemperatureC <= 80 &&
      isFiniteNumber(outdoorHumidityPct) &&
      outdoorHumidityPct >= 0 &&
      outdoorHumidityPct <= 100 &&
      isFiniteNumber(outdoorAbsoluteHumidityGm3) &&
      outdoorAbsoluteHumidityGm3 >= 0);
  const validFanMode =
    typeof fanMode === "string" && (TELEMETRY.fanModes as readonly string[]).includes(fanMode);
  const validFanStatus =
    typeof fanStatus === "string" &&
    (TELEMETRY.fanStatuses as readonly string[]).includes(fanStatus);
  const fanStatusIsManual = fanStatus === "on_manual" || fanStatus === "off_manual";
  const fanStatusIsOn =
    fanStatus === "on_humidity" || fanStatus === "on_temperature" || fanStatus === "on_manual";

  if (
    typeof nodeId !== "string" ||
    nodeId !== topicNodeId ||
    !TELEMETRY.nodeIdPattern.test(nodeId) ||
    !Number.isSafeInteger(seq) ||
    (seq as number) < 1 ||
    !Number.isSafeInteger(uptimeMs) ||
    (uptimeMs as number) < 0 ||
    !isFiniteNumber(temperatureC) ||
    temperatureC < -40 ||
    temperatureC > 80 ||
    !isFiniteNumber(humidityPct) ||
    humidityPct < 0 ||
    humidityPct > 100 ||
    !isFiniteNumber(indoorAbsoluteHumidityGm3) ||
    indoorAbsoluteHumidityGm3 < 0 ||
    !outdoorValuesValid ||
    typeof fanOn !== "boolean" ||
    !validFanMode ||
    !validFanStatus ||
    fanStatusIsManual !== (fanMode === "manual") ||
    fanOn !== fanStatusIsOn ||
    typeof ledOn !== "boolean" ||
    typeof buzzerOn !== "boolean" ||
    typeof alertActive !== "boolean" ||
    (gasRaw != null &&
      (!Number.isInteger(gasRaw) || (gasRaw as number) < 0 || (gasRaw as number) > 4095)) ||
    (gasWarmup != null && typeof gasWarmup !== "boolean") ||
    (gasAlertActive != null && typeof gasAlertActive !== "boolean") ||
    !Number.isInteger(intervalSec) ||
    (intervalSec as number) < TELEMETRY.minIntervalSec ||
    (intervalSec as number) > TELEMETRY.maxIntervalSec
  ) {
    throw new Error("invalid telemetry payload");
  }
  return {
    nodeId,
    seq: seq as number,
    uptimeMs: uptimeMs as number,
    temperatureC,
    humidityPct,
    indoorAbsoluteHumidityGm3,
    outdoorTemperatureC: outdoorTemperatureC === undefined ? null : (outdoorTemperatureC as number),
    outdoorHumidityPct: outdoorHumidityPct === undefined ? null : (outdoorHumidityPct as number),
    outdoorAbsoluteHumidityGm3:
      outdoorAbsoluteHumidityGm3 === undefined ? null : (outdoorAbsoluteHumidityGm3 as number),
    fanOn,
    fanMode: fanMode as TelemetryPayload["fanMode"],
    fanStatus: fanStatus as TelemetryPayload["fanStatus"],
    ledOn,
    buzzerOn,
    alertActive,
    gasRaw: (gasRaw as number | null | undefined) ?? null,
    gasWarmup: (gasWarmup as boolean | null | undefined) ?? null,
    gasAlertActive: (gasAlertActive as boolean | null | undefined) ?? null,
    intervalSec: intervalSec as number,
  };
}

const shiftUtcMonthClamped = (date: Date, months: number): Date => {
  const result = new Date(date),
    day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDay = new Date(
    Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0),
  ).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
};

export class TelemetryService {
  constructor(private readonly db: Database) {}

  async ingest(topicNodeId: string, payload: Uint8Array) {
    if (!TELEMETRY.nodeIdPattern.test(topicNodeId)) throw new Error("invalid telemetry topic");
    const parsed = parseTelemetryPayload(payload, topicNodeId);
    const [node] = await this.db
      .select({ id: nodes.id })
      .from(nodes)
      .where(and(eq(nodes.nodeId, topicNodeId), eq(nodes.isActive, true)))
      .limit(1);
    if (!node) throw new Error(`telemetry from unknown or inactive node: ${topicNodeId}`);

    const { nodeId: _firmwareNodeId, ...values } = parsed;
    const [record] = await this.db
      .insert(telemetry)
      .values({ ...values, nodeId: node.id })
      .returning();
    return record;
  }

  async queryForUser(userId: string, nodeName: string, from: Date, to: Date, limit: number, latest = false) {
    const now = new Date();
    const oldest = shiftUtcMonthClamped(now, -TELEMETRY.retentionMonths);
    if (from < oldest || to > now || from >= to || to > shiftUtcMonthClamped(from, 1)) {
      throw new RangeError(
        "telemetry range must be within the last six months and at most one UTC calendar month",
      );
    }

    const rows = await this.queryAuthorized(userId, nodeName, { from, to, limit, latest });
    return latest ? rows.reverse() : rows;
  }

  async latestForUser(userId: string, nodeName: string) {
    const rows = await this.queryAuthorized(userId, nodeName);
    return rows[0] ?? null;
  }

  private async queryAuthorized(
    userId: string,
    nodeName: string,
    range?: { from: Date; to: Date; limit: number; latest: boolean },
  ) {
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
        id: telemetry.id,
        nodeId: nodes.nodeId,
        seq: telemetry.seq,
        uptimeMs: telemetry.uptimeMs,
        temperatureC: telemetry.temperatureC,
        humidityPct: telemetry.humidityPct,
        indoorAbsoluteHumidityGm3: telemetry.indoorAbsoluteHumidityGm3,
        outdoorTemperatureC: telemetry.outdoorTemperatureC,
        outdoorHumidityPct: telemetry.outdoorHumidityPct,
        outdoorAbsoluteHumidityGm3: telemetry.outdoorAbsoluteHumidityGm3,
        fanOn: telemetry.fanOn,
        fanMode: telemetry.fanMode,
        fanStatus: telemetry.fanStatus,
        ledOn: telemetry.ledOn,
        buzzerOn: telemetry.buzzerOn,
        alertActive: telemetry.alertActive,
        gasRaw: telemetry.gasRaw,
        gasWarmup: telemetry.gasWarmup,
        gasAlertActive: telemetry.gasAlertActive,
        intervalSec: telemetry.intervalSec,
        receivedAt: telemetry.receivedAt,
      })
      .from(telemetry)
      .innerJoin(nodes, eq(telemetry.nodeId, nodes.id))
      .innerJoin(userNodeAccess, eq(userNodeAccess.nodeId, nodes.id))
      .innerJoin(users, eq(userNodeAccess.userId, users.id))
      .where(
        and(
          eq(users.id, userId),
          eq(users.isActive, true),
          eq(nodes.nodeId, nodeName),
          eq(nodes.isActive, true),
          range ? gte(telemetry.receivedAt, range.from) : undefined,
          range ? lt(telemetry.receivedAt, range.to) : undefined,
        ),
      )
      .orderBy(
        ...(range && !range.latest ? [asc(telemetry.receivedAt)] : [desc(telemetry.receivedAt), desc(telemetry.id)]),
      )
      .limit(range?.limit ?? 1);
  }
}
