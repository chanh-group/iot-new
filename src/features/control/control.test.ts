import { describe, expect, test } from "bun:test";
import { Elysia } from "elysia";
import { createControlRouter } from "./handle";
import { ControlService, validFanMargins } from "./service";
import { status } from "elysia";

const thresholds = {
  cmd: "setAlertThresholds" as const,
  tempHighC: 100, tempClearC: 0,
  humidityHighPct: 100, humidityClearPct: 0,
  gasHighRaw: 4095, gasClearRaw: 0,
};

function fixture(authorized = true, authenticated = true) {
  let record: any;
  const published: any[] = [];
  const db = {
    select(projection?: unknown) {
      const chain = {
        from: () => chain, innerJoin: () => chain, where: () => chain,
        limit: async () => projection ? (authorized ? [{ id: "node-uuid", nodeId: "node-1" }] : []) : (record ? [record] : []),
      };
      return chain;
    },
    insert() {
      return { values(values: any) {
        record = { id: "record-id", response: null, respondedAt: null, ...values };
        return { returning: async () => [record], onConflictDoNothing: async () => {} };
      } };
    },
    update() {
      return { set(values: any) { return { where: async () => { Object.assign(record, values); } }; } };
    },
  };
  const mqtt = { publish: async (...args: any[]) => { published.push(args); } };
  const auth = { requirePrincipal: async () => {
    if (!authenticated) throw status(401, { error: "UNAUTHORIZED" });
    return { id: "user-id", username: "user", role: "user" as const };
  } };
  const app = new Elysia().group("/api", app => app.use(createControlRouter({ db: db as any, auth, mqtt })));
  const request = (path: string, method = "GET", body?: unknown) => app.handle(new Request(`http://localhost/api/nodes/node-1${path}`, {
    method, ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  }));
  return { request, published, service: new ControlService(db as any, mqtt) };
}

describe("config lookup", () => {
  const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));

  test("requires authentication and node access and reports missing records", async () => {
    expect((await fixture(true, false).request("/config/missing")).status).toBe(401);
    expect((await fixture(false).request("/config/missing")).status).toBe(403);
    const missing = await fixture().request("/config/missing");
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: "CONFIG_NOT_FOUND" });
  });

  test("returns the stored record and full validated ACK", async () => {
    const f = fixture();
    const post = await f.request("/config", "POST", { intervalSec: 15 });
    expect(post.status).toBe(202);
    const sent = await post.json();
    const ack = { type: "configAck", nodeId: "node-1", requestId: sent.requestId, ok: true, intervalSec: 15, uptimeMs: 1234 };
    for (const invalid of [{ nodeId: "other" }, { requestId: "" }, { ok: "true" }, { intervalSec: 4 }, { intervalSec: 31 }, { intervalSec: 10.5 }]) {
      await expect(f.service.ingestResponse("node-1", bytes({ ...ack, ...invalid }))).rejects.toThrow();
    }
    await f.service.ingestResponse("node-1", bytes(ack));
    const response = await f.request(`/config/${sent.requestId}`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ requestId: sent.requestId, intervalSec: 15, status: "applied", response: ack, respondedAt: expect.any(String) });
  });
});

describe("fan margins", () => {
  const margins = { cmd: "setFanMargins", fanAhOnGm3: 20, fanAhKeepGm3: 0, fanCoolOnC: 1.5, fanCoolKeepC: 1.5 };
  const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));

  test("publishes, observes, and propagates ACK state", async () => {
    const f = fixture();
    const post = await f.request("/commands", "POST", margins);
    expect(post.status).toBe(202);
    const sent = await post.json();
    expect(JSON.parse(f.published[0][1])).toEqual({ ...margins, requestId: sent.requestId });
    expect(f.published[0][2]).toEqual({ qos: 0, retain: false });
    await f.service.observeCommand("node-1", bytes({ ...margins, requestId: "observed" }));
    const state = {
      fanOn: false, fanMode: "auto", fanStatus: "off", ledOn: false, buzzerOn: false, intervalSec: 10,
      tempHighC: 100, tempClearC: 0, humidityHighPct: 100, humidityClearPct: 0, gasHighRaw: 4095, gasClearRaw: 0,
      fanAhOnGm3: 20, fanAhKeepGm3: 0, fanCoolOnC: 1.5, fanCoolKeepC: 1.5,
    };
    const ack = { type: "commandAck", nodeId: "node-1", requestId: sent.requestId, cmd: margins.cmd, ok: true, state, uptimeMs: 1234 };
    await f.service.ingestResponse("node-1", bytes(ack));
    const lookup = await f.request(`/commands/${sent.requestId}`);
    expect(lookup.status).toBe(200);
    const record = await lookup.json();
    expect(record.status).toBe("applied");
    expect(record.response).toEqual(ack);
    expect(record.response.state).toEqual(state);
  });

  test("rejects invalid margins at HTTP and MQTT boundaries", async () => {
    const f = fixture();
    for (const invalid of [
      { fanAhOnGm3: -1 }, { fanAhKeepGm3: -1 }, { fanAhOnGm3: 21 }, { fanAhKeepGm3: 21 },
      { fanCoolOnC: -1 }, { fanCoolKeepC: -1 }, { fanCoolOnC: 21 }, { fanCoolKeepC: 21 },
      { fanAhOnGm3: 1, fanAhKeepGm3: 2 }, { fanCoolOnC: 1, fanCoolKeepC: 2 },
      { fanAhOnGm3: undefined }, { fanCoolKeepC: "1" },
    ]) {
      const body = { ...margins, ...invalid };
      expect((await f.request("/commands", "POST", body)).status).toBe(422);
      await expect(f.service.observeCommand("node-1", bytes({ ...body, requestId: "bad" }))).rejects.toThrow("invalid command event");
    }
    for (const field of ["fanAhOnGm3", "fanAhKeepGm3", "fanCoolOnC", "fanCoolKeepC"]) {
      for (const value of [NaN, Infinity, -Infinity]) expect(validFanMargins({ ...margins, [field]: value })).toBe(false);
    }
    expect(f.published).toHaveLength(0);
  });
});

describe("silence alarm", () => {
  const command = { cmd: "silenceAlarm" };

  test("publishes the command and exposes the firmware acknowledgment", async () => {
    const f = fixture();
    const post = await f.request("/commands", "POST", command);
    expect(post.status).toBe(202);
    const { requestId } = await post.json();
    expect(f.published[0]).toEqual([
      "iot/nodes/node-1/commands",
      JSON.stringify({ ...command, requestId }),
      { qos: 0, retain: false },
    ]);

    const ack = {
      ...command,
      type: "commandAck",
      nodeId: "node-1",
      requestId,
      ok: true,
      state: { alertActive: true, alarmSilenced: true, ledOn: false, buzzerOn: false },
    };
    await f.service.ingestResponse("node-1", new TextEncoder().encode(JSON.stringify(ack)));
    const lookup = await f.request(`/commands/${requestId}`);
    expect(lookup.status).toBe(200);
    expect(await lookup.json()).toMatchObject({ requestId, status: "applied", response: ack });
  });

  test("accepts the command when observed on MQTT", async () => {
    const f = fixture();
    const payload = { ...command, requestId: "observed-silence" };
    await f.service.observeCommand("node-1", new TextEncoder().encode(JSON.stringify(payload)));
    const lookup = await f.request(`/commands/${payload.requestId}`);
    expect(lookup.status).toBe(200);
    expect(await lookup.json()).toMatchObject({ status: "observed", command: payload });
  });
});

describe("control thresholds and command lookup", () => {
  test("publishes nonretained and exposes the full ACK through authorized lookup", async () => {
    const f = fixture();
    const post = await f.request("/commands", "POST", thresholds);
    expect(post.status).toBe(202);
    const sent = await post.json();
    expect(f.published[0][0]).toBe("iot/nodes/node-1/commands");
    expect(f.published[0][2]).toEqual({ qos: 0, retain: false });
    expect(JSON.parse(f.published[0][1])).toEqual({ ...thresholds, requestId: sent.requestId });
    const ack = { type: "commandAck", nodeId: "node-1", requestId: sent.requestId, ok: true, ...thresholds };
    await f.service.ingestResponse("node-1", new TextEncoder().encode(JSON.stringify(ack)));
    const get = await f.request(`/commands/${sent.requestId}`);
    expect(get.status).toBe(200);
    expect((await get.json()).response).toEqual(ack);
  });

  test("rejects invalid or incomplete thresholds", async () => {
    const f = fixture();
    for (const body of [
      { ...thresholds, tempClearC: 100 }, { ...thresholds, tempClearC: -1 },
      { ...thresholds, tempHighC: 101 }, { ...thresholds, humidityHighPct: 101 },
      { ...thresholds, humidityClearPct: -1 }, { ...thresholds, humidityClearPct: 100 },
      { ...thresholds, gasHighRaw: 1.5 }, { ...thresholds, gasClearRaw: -1 },
      { ...thresholds, gasHighRaw: 4096 }, { ...thresholds, gasClearRaw: 4095 },
      { ...thresholds, gasHighRaw: undefined },
    ]) expect((await f.request("/commands", "POST", body)).status).toBe(422);
    expect(f.published).toHaveLength(0);
  });

  test("lookup denies access before searching, and returns 404 for missing record", async () => {
    expect((await fixture(false).request("/commands/unknown")).status).toBe(403);
    const missing = await fixture().request("/commands/unknown");
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: "COMMAND_NOT_FOUND" });
  });

  test("observed MQTT commands validate thresholds and ping remains supported", async () => {
    const f = fixture();
    const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
    await f.service.observeCommand("node-1", bytes({ ...thresholds, requestId: "observed" }));
    for (const invalid of [
      { tempClearC: -1 }, { tempHighC: 101 }, { humidityClearPct: -1 },
      { humidityHighPct: 101 }, { gasHighRaw: 1.5 }, { gasHighRaw: 4096 },
      { gasClearRaw: -1 }, { tempClearC: 100 }, { humidityClearPct: 100 }, { gasClearRaw: 4095 },
    ]) {
      await expect(f.service.observeCommand("node-1", bytes({ ...thresholds, ...invalid, requestId: "bad" }))).rejects.toThrow("invalid command event");
    }
    expect((await f.request("/commands", "POST", { cmd: "ping" })).status).toBe(202);
  });
});
