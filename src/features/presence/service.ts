import { and, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { httpError } from "../access/errors";
import { userNodeAccess } from "../access/schema";
import { nodes } from "../nodes/schema";
import { users } from "../users/schema";
import { PRESENCE } from "./constants";
import { nodePresence } from "./schema";

type Database = PostgresJsDatabase<any>;
type PresencePayload = {
  nodeId: string;
  type: "presence";
  online: boolean;
  intervalSec?: number;
  fanMode?: "auto" | "manual";
  ip?: string;
  firmware?: string;
  uptimeMs?: number;
  reason?: "lwt";
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function parsePresencePayload(payload: Uint8Array, topicNodeId: string): PresencePayload {
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder().decode(payload));
  } catch {
    throw new Error("invalid presence JSON");
  }
  if (!isRecord(value)) throw new Error("presence payload must be an object");

  if (
    value.nodeId !== topicNodeId ||
    typeof value.nodeId !== "string" ||
    value.nodeId.length > 128 ||
    !PRESENCE.nodeIdPattern.test(value.nodeId) ||
    value.type !== "presence" ||
    typeof value.online !== "boolean"
  ) {
    throw new Error("invalid presence payload");
  }

  if (value.online) {
    if (
      !Number.isSafeInteger(value.intervalSec) ||
      (value.intervalSec as number) < 5 ||
      (value.intervalSec as number) > 30 ||
      (value.fanMode !== "auto" && value.fanMode !== "manual") ||
      typeof value.ip !== "string" ||
      value.ip.length > 45 ||
      typeof value.firmware !== "string" ||
      value.firmware.length > 128 ||
      !Number.isSafeInteger(value.uptimeMs) ||
      (value.uptimeMs as number) < 0
    ) {
      throw new Error("invalid online presence payload");
    }
  } else if (value.reason !== "lwt") {
    throw new Error("invalid offline presence payload");
  }

  return value as unknown as PresencePayload;
}

export class PresenceService {
  constructor(private readonly db: Database) {}

  async ingest(topicNodeId: string, payload: Uint8Array, retained: boolean) {
    if (!PRESENCE.nodeIdPattern.test(topicNodeId)) throw new Error("invalid presence topic");
    const parsed = parsePresencePayload(payload, topicNodeId);
    const [node] = await this.db
      .select({ id: nodes.id })
      .from(nodes)
      .where(and(eq(nodes.nodeId, topicNodeId), eq(nodes.isActive, true)))
      .limit(1);
    if (!node) throw new Error(`presence from unknown or inactive node: ${topicNodeId}`);

    const [record] = await this.db
      .insert(nodePresence)
      .values({
        nodeId: node.id,
        online: parsed.online,
        retained,
        intervalSec: parsed.online ? parsed.intervalSec! : null,
        fanMode: parsed.online ? parsed.fanMode! : null,
        ip: parsed.online ? parsed.ip! : null,
        firmware: parsed.online ? parsed.firmware! : null,
        uptimeMs: parsed.online ? parsed.uptimeMs! : null,
        reason: parsed.online ? null : parsed.reason!,
        receivedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: nodePresence.nodeId,
        set: {
          online: parsed.online,
          retained,
          intervalSec: parsed.online ? parsed.intervalSec! : null,
          fanMode: parsed.online ? parsed.fanMode! : null,
          ip: parsed.online ? parsed.ip! : null,
          firmware: parsed.online ? parsed.firmware! : null,
          uptimeMs: parsed.online ? parsed.uptimeMs! : null,
          reason: parsed.online ? null : parsed.reason!,
          receivedAt: new Date(),
        },
      })
      .returning();
    return record;
  }

  async queryForUser(userId: string, nodeName: string) {
    const [presence] = await this.db
      .select({
        nodeId: nodes.nodeId,
        online: nodePresence.online,
        retained: nodePresence.retained,
        intervalSec: nodePresence.intervalSec,
        fanMode: nodePresence.fanMode,
        ip: nodePresence.ip,
        firmware: nodePresence.firmware,
        uptimeMs: nodePresence.uptimeMs,
        reason: nodePresence.reason,
        receivedAt: nodePresence.receivedAt,
      })
      .from(userNodeAccess)
      .innerJoin(nodes, eq(userNodeAccess.nodeId, nodes.id))
      .innerJoin(users, eq(userNodeAccess.userId, users.id))
      .leftJoin(nodePresence, eq(nodePresence.nodeId, nodes.id))
      .where(
        and(
          eq(users.id, userId),
          eq(users.isActive, true),
          eq(nodes.nodeId, nodeName),
          eq(nodes.isActive, true),
        ),
      )
      .limit(1);
    if (!presence) httpError("FORBIDDEN");

    return {
      ...presence,
      observed: presence.receivedAt !== null,
      statusMayBeStale: true,
    };
  }
}
