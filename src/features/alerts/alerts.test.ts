import { describe, expect, test } from "bun:test";
import { AlertsService, parseAlertPayload } from "./service";

const gasAlert = {
  nodeId: "node-1", alertId: "node-1-boot-1", type: "gas_high",
  severity: "warning", metric: "gasRaw", value: 800, threshold: 700, uptimeMs: 1234,
};
const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));

describe("gas alerts", () => {
  test("accepts and persists a firmware gas alert", async () => {
    let saved: any;
    const db = {
      select: () => ({ from: () => ({ where: () => ({ limit: async () => [{ id: "node-uuid" }] }) }) }),
      insert: () => ({ values: (values: any) => {
        saved = values;
        return { onConflictDoNothing: () => ({ returning: async () => [{ id: "alert-uuid" }] }) };
      } }),
    };
    expect(await new AlertsService(db as any).ingest("node-1", encode(gasAlert))).toBe(true);
    expect(saved).toMatchObject({ nodeId: "node-uuid", type: "gas_high", severity: "warning", payload: gasAlert });
  });

  test("rejects invalid gas alert fields and identity", () => {
    for (const changes of [
      { severity: "error" }, { metric: "temperatureC" }, { value: undefined },
      { threshold: undefined }, { value: "800" }, { threshold: null },
      { value: Infinity }, { threshold: NaN }, { nodeId: "other" }, { uptimeMs: -1 },
    ]) {
      expect(() => parseAlertPayload(encode({ ...gasAlert, ...changes }), "node-1")).toThrow();
    }
  });

  test("continues validating existing threshold and sensor alerts", () => {
    const temp = { ...gasAlert, type: "temp_high", metric: "temperatureC" };
    const humidity = { ...gasAlert, type: "humidity_high", metric: "humidityPct" };
    const fault = { ...gasAlert, type: "sensor_fault", severity: "error", sensor: "dht22_in", error: "read_failed" };
    const recovered = { ...gasAlert, type: "sensor_recovered", severity: "info", sensor: "dht22_out" };
    for (const alert of [temp, humidity, fault, recovered]) {
      expect(parseAlertPayload(encode(alert), "node-1") as unknown).toEqual(alert);
    }
    expect(() => parseAlertPayload(encode({ ...temp, value: null }), "node-1")).toThrow();
    expect(() => parseAlertPayload(encode({ ...fault, sensor: "unknown" }), "node-1")).toThrow();
  });
});
