import { and, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

import { userNodeAccess } from "../access/schema";
import { httpError } from "../access/errors";
import { nodes } from "../nodes/schema";
import { users } from "../users/schema";
import { CONTROL, type CommandRequest, type MqttPublisher } from "./constants";
import { commandHistory, configHistory } from "./schema";

type Database = PostgresJsDatabase<any>;
type JsonRecord = Record<string, unknown>;
const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const parseJson = (payload: Uint8Array): unknown => {
  try {
    return JSON.parse(new TextDecoder().decode(payload));
  } catch {
    throw new Error("invalid control JSON");
  }
};

const isRequestId = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length >= CONTROL.minRequestIdLength &&
  value.length <= CONTROL.maxRequestIdLength;

export function validThresholds(value: JsonRecord): boolean {
  const pairs = [
    [value.tempClearC, value.tempHighC, 0, 100],
    [value.humidityClearPct, value.humidityHighPct, 0, 100],
    [value.gasClearRaw, value.gasHighRaw, 0, 4095],
  ];
  return pairs.every(([clear, high, min, max], index) =>
    typeof clear === "number" && Number.isFinite(clear) &&
    typeof high === "number" && Number.isFinite(high) &&
    typeof min === "number" && typeof max === "number" &&
    clear >= min && high <= max && clear < high &&
    (index !== 2 || (Number.isInteger(clear) && Number.isInteger(high))),
  );
}

export function validFanMargins(value: JsonRecord): boolean {
  return [[value.fanAhKeepGm3, value.fanAhOnGm3], [value.fanCoolKeepC, value.fanCoolOnC]].every(
    ([keep, on]) => typeof keep === "number" && Number.isFinite(keep) &&
      typeof on === "number" && Number.isFinite(on) && keep >= 0 && on <= 20 && keep <= on,
  );
}

export class ControlService {
  constructor(
    private readonly db: Database,
    private readonly mqtt: MqttPublisher,
  ) {}

  private async authorizedNode(userId: string, nodeName: string) {
    const [access] = await this.db
      .select({ id: nodes.id, nodeId: nodes.nodeId })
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
    return access;
  }

  async getCommand(userId: string, nodeName: string, requestId: string) {
    const node = await this.authorizedNode(userId, nodeName);
    const [record] = await this.db
      .select()
      .from(commandHistory)
      .where(and(eq(commandHistory.nodeId, node.id), eq(commandHistory.requestId, requestId)))
      .limit(1);
    if (!record) httpError("COMMAND_NOT_FOUND");
    return record;
  }

  async getConfig(userId: string, nodeName: string, requestId: string) {
    const node = await this.authorizedNode(userId, nodeName);
    const [record] = await this.db
      .select()
      .from(configHistory)
      .where(and(eq(configHistory.nodeId, node.id), eq(configHistory.requestId, requestId)))
      .limit(1);
    if (!record) httpError("CONFIG_NOT_FOUND");
    return record;
  }

  async sendCommand(userId: string, nodeName: string, command: CommandRequest) {
    const node = await this.authorizedNode(userId, nodeName);
    const requestId = crypto.randomUUID();
    const payload = { ...command, requestId };
    const [record] = await this.db
      .insert(commandHistory)
      .values({
        nodeId: node.id,
        userId,
        requestId,
        command: payload,
        source: "http",
        status: "pending",
      })
      .returning();
    try {
      await this.mqtt.publish(
        `${CONTROL.topicPrefix}${node.nodeId}${CONTROL.commandsTopic}`,
        JSON.stringify(payload),
        {
          qos: 0,
          retain: false,
        },
      );
    } catch (error) {
      await this.db
        .update(commandHistory)
        .set({ status: "failed" })
        .where(eq(commandHistory.id, record.id));
      throw error;
    }
    await this.db
      .update(commandHistory)
      .set({ status: "published" })
      .where(and(eq(commandHistory.id, record.id), eq(commandHistory.status, "pending")));
    return { ...record, status: "published", requestId };
  }

  async sendConfig(userId: string, nodeName: string, intervalSec: number) {
    const node = await this.authorizedNode(userId, nodeName);
    const requestId = crypto.randomUUID();
    const payload = { requestId, intervalSec };
    const [record] = await this.db
      .insert(configHistory)
      .values({ nodeId: node.id, userId, requestId, intervalSec, status: "pending" })
      .returning();
    try {
      await this.mqtt.publish(
        `${CONTROL.topicPrefix}${node.nodeId}${CONTROL.configTopic}`,
        JSON.stringify(payload),
        {
          qos: 0,
          retain: true,
        },
      );
    } catch (error) {
      await this.db
        .update(configHistory)
        .set({ status: "failed" })
        .where(eq(configHistory.id, record.id));
      throw error;
    }
    await this.db
      .update(configHistory)
      .set({ status: "published" })
      .where(and(eq(configHistory.id, record.id), eq(configHistory.status, "pending")));
    return { ...record, status: "published", requestId };
  }

  async observeCommand(topicNodeId: string, payloadBytes: Uint8Array) {
    if (!CONTROL.nodeIdPattern.test(topicNodeId)) throw new Error("invalid command topic");
    const payload = parseJson(payloadBytes);
    if (!isRecord(payload) || !isRequestId(payload.requestId) || !this.validCommand(payload)) {
      throw new Error("invalid command event");
    }
    const [node] = await this.db
      .select({ id: nodes.id })
      .from(nodes)
      .where(and(eq(nodes.nodeId, topicNodeId), eq(nodes.isActive, true)))
      .limit(1);
    if (!node) throw new Error("command event from unknown or inactive node");
    await this.db
      .insert(commandHistory)
      .values({
        nodeId: node.id,
        requestId: payload.requestId,
        command: payload,
        source: "app",
        status: "observed",
      })
      .onConflictDoNothing();
  }

  async ingestResponse(topicNodeId: string, payloadBytes: Uint8Array) {
    if (!CONTROL.nodeIdPattern.test(topicNodeId)) throw new Error("invalid response topic");
    const value = parseJson(payloadBytes);
    if (
      !isRecord(value) ||
      value.nodeId !== topicNodeId ||
      !isRequestId(value.requestId) ||
      typeof value.ok !== "boolean"
    ) {
      throw new Error("invalid response payload");
    }
    const [node] = await this.db
      .select({ id: nodes.id })
      .from(nodes)
      .where(eq(nodes.nodeId, topicNodeId))
      .limit(1);
    if (!node) throw new Error("response from unknown node");
    const respondedAt = new Date();
    const status = value.ok ? "applied" : "rejected";
    if (value.type === "commandAck") {
      if (
        typeof value.cmd !== "string" ||
        !CONTROL.commandNames.includes(value.cmd as (typeof CONTROL.commandNames)[number])
      ) {
        throw new Error("invalid command acknowledgment");
      }
      await this.db
        .update(commandHistory)
        .set({ status, response: value, respondedAt })
        .where(
          and(eq(commandHistory.nodeId, node.id), eq(commandHistory.requestId, value.requestId)),
        );
      return;
    }
    if (value.type === "configAck" && Number.isInteger(value.intervalSec) &&
        (value.intervalSec as number) >= CONTROL.minIntervalSec &&
        (value.intervalSec as number) <= CONTROL.maxIntervalSec) {
      await this.db
        .update(configHistory)
        .set({ status, response: value, respondedAt })
        .where(
          and(
            eq(configHistory.nodeId, node.id),
            eq(configHistory.requestId, value.requestId),
            value.ok ? eq(configHistory.intervalSec, value.intervalSec as number) : undefined,
          ),
        );
      return;
    }
    throw new Error("unsupported response type");
  }

  private validCommand(
    value: JsonRecord,
  ): value is JsonRecord & CommandRequest & { requestId: string } {
    if (value.cmd === "setAlertThresholds") return validThresholds(value);
    if (value.cmd === "setFanMargins") return validFanMargins(value);
    if (value.cmd === "setFanMode") {
      return value.mode === "auto" || (value.mode === "manual" && typeof value.on === "boolean");
    }
    if (value.cmd === "setFan" || value.cmd === "setLed") return typeof value.on === "boolean";
    return value.cmd === "ping" || value.cmd === "silenceAlarm";
  }
}
