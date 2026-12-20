import { describe, expect, test } from "bun:test";
import { Elysia } from "elysia";
import { PgDialect } from "drizzle-orm/pg-core";
import { createTelemetryRouter } from "./handle";
import { parseTelemetryPayload, TelemetryService } from "./service";

const row = {
  id: "00000000-0000-0000-0000-000000000002",
  nodeId: "node-1",
  seq: 1,
  uptimeMs: 1,
  temperatureC: 20,
  humidityPct: 50,
  indoorAbsoluteHumidityGm3: null,
  outdoorTemperatureC: null,
  outdoorHumidityPct: null,
  outdoorAbsoluteHumidityGm3: null,
  fanOn: false,
  fanMode: null,
  fanStatus: null,
  ledOn: false,
  buzzerOn: false,
  alertActive: false,
  gasRaw: null as number | null,
  gasWarmup: null as boolean | null,
  gasAlertActive: null as boolean | null,
  intervalSec: 10,
  receivedAt: new Date("2026-01-01T00:00:00Z"),
};

function fixture(
  options: { authorized?: boolean; authenticated?: boolean; records?: (typeof row)[] } = {},
) {
  const queries: any[] = [];
  const db = {
    select(projection: unknown) {
      const query: any = { joins: 0, projection };
      queries.push(query);
      const chain = {
        from: (table: unknown) => {
          query.from = table;
          return chain;
        },
        innerJoin: () => {
          query.joins++;
          return chain;
        },
        where: (condition: unknown) => {
          query.where = condition;
          return chain;
        },
        orderBy: (...order: unknown[]) => {
          query.order = order;
          return chain;
        },
        limit: async (limit: number) => {
          query.limit = limit;
          if (query.joins === 2) return options.authorized === false ? [] : [{ nodeId: "uuid" }];
          const descending = new PgDialect().sqlToQuery(query.order[0]).sql.endsWith(" desc");
          return (options.records ?? [])
            .slice()
            .sort((a, b) => {
              const difference = a.receivedAt.getTime() - b.receivedAt.getTime() || a.id.localeCompare(b.id);
              return descending ? -difference : difference;
            })
            .slice(0, limit);
        },
      };
      return chain;
    },
  };
  const auth = {
    requirePrincipal: async () => {
      if (options.authenticated === false)
        throw Object.assign(new Error("unauthorized"), { status: 401 });
      return { id: "user-id", username: "user", role: "user" as const };
    },
  };
  const app = new Elysia().group("/api", (app) =>
    app.use(createTelemetryRouter({ db: db as any, auth })),
  );
  return {
    queries,
    request: (path = "/telemetry/latest") =>
      app.handle(new Request(`http://localhost/api/nodes/node-1${path}`)),
  };
}

const payload = {
  nodeId: "node-1",
  seq: 1,
  uptimeMs: 1,
  temperatureC: 20,
  humidityPct: 50,
  indoorAbsoluteHumidityGm3: 8,
  fanOn: false,
  fanMode: "auto",
  fanStatus: "idle",
  ledOn: false,
  buzzerOn: false,
  alertActive: false,
  intervalSec: 10,
};
const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));

describe("gas telemetry", () => {
  test("accepts absent, null and independently supplied valid fields", () => {
    for (const fields of [
      {},
      { gasRaw: null, gasWarmup: null, gasAlertActive: null },
      { gasRaw: 0 },
      { gasRaw: 4095, gasWarmup: false, gasAlertActive: true },
      { gasWarmup: true },
      { gasAlertActive: false },
    ]) {
      const parsed = parseTelemetryPayload(encode({ ...payload, ...fields }), "node-1");
      expect(parsed.gasRaw).toBe((fields as any).gasRaw ?? null);
      expect(parsed.gasWarmup).toBe((fields as any).gasWarmup ?? null);
      expect(parsed.gasAlertActive).toBe((fields as any).gasAlertActive ?? null);
    }
  });

  test("rejects invalid gas fields", () => {
    for (const fields of [
      { gasRaw: -1 },
      { gasRaw: 4096 },
      { gasRaw: 1.5 },
      { gasRaw: "1" },
      { gasWarmup: 0 },
      { gasWarmup: "false" },
      { gasAlertActive: 1 },
      { gasAlertActive: [] },
    ]) {
      expect(() => parseTelemetryPayload(encode({ ...payload, ...fields }), "node-1")).toThrow();
    }
  });

  test("ingest persists gas values and normalizes missing values", async () => {
    const inserted: any[] = [];
    const db = {
      select: () => ({ from: () => ({ where: () => ({ limit: async () => [{ id: "uuid" }] }) }) }),
      insert: () => ({
        values: (values: unknown) => {
          inserted.push(values);
          return { returning: async () => [values] };
        },
      }),
    };
    const service = new TelemetryService(db as any);
    await service.ingest("node-1", encode(payload));
    await service.ingest(
      "node-1",
      encode({ ...payload, gasRaw: 123, gasWarmup: false, gasAlertActive: true }),
    );
    expect(inserted[0]).toMatchObject({
      nodeId: "uuid",
      gasRaw: null,
      gasWarmup: null,
      gasAlertActive: null,
    });
    expect(inserted[1]).toMatchObject({
      nodeId: "uuid",
      gasRaw: 123,
      gasWarmup: false,
      gasAlertActive: true,
    });
  });

  test("latest and history return gas values including null for old rows", async () => {
    const now = new Date();
    const from = new Date(now.getTime() - 60_000).toISOString();
    for (const record of [row, { ...row, gasRaw: 4095, gasWarmup: false, gasAlertActive: true }]) {
      const f = fixture({ records: [record] });
      const latest = await f.request();
      expect(latest.status).toBe(200);
      expect(await latest.json()).toMatchObject({
        gasRaw: record.gasRaw,
        gasWarmup: record.gasWarmup,
        gasAlertActive: record.gasAlertActive,
      });
      const history = await f.request(`/telemetry?from=${from}&to=${now.toISOString()}`);
      expect(history.status).toBe(200);
      expect(await history.json()).toMatchObject([
        {
          gasRaw: record.gasRaw,
          gasWarmup: record.gasWarmup,
          gasAlertActive: record.gasAlertActive,
        },
      ]);
      for (const query of [f.queries[1], f.queries[3]]) {
        expect(Object.keys(query.projection)).toEqual(
          expect.arrayContaining(["gasRaw", "gasWarmup", "gasAlertActive"]),
        );
      }
    }
  });
});

describe("latest telemetry", () => {
  test("order=latest returns the newest 500 in ascending order, legacy returns oldest", async () => {
    const now = new Date();
    const records = Array.from({ length: 600 }, (_, i) => ({
      ...row, seq: i + 1, receivedAt: new Date(now.getTime() - (600 - i) * 5000),
    }));
    const f = fixture({ records });
    const from = new Date(now.getTime() - 3600_000).toISOString();
    const path = `/telemetry?from=${from}&to=${now.toISOString()}&limit=500`;
    const newest = await f.request(`${path}&order=latest`);
    expect(newest.status).toBe(200);
    const newestRows = await newest.json();
    expect(newestRows.map((item: typeof row) => item.seq)).toEqual(records.slice(100).map((item) => item.seq));
    const dialect = new PgDialect();
    expect(f.queries[1].order.map((part: any) => dialect.sqlToQuery(part).sql)).toEqual([
      '"telemetry"."received_at" desc', '"telemetry"."id" desc',
    ]);
    const legacy = await f.request(path);
    expect((await legacy.json()).map((item: typeof row) => item.seq)).toEqual(records.slice(0, 500).map((item) => item.seq));
    expect((await f.request(`${path}&order=invalid`)).status).toBe(400);
  });
  test("requires authentication and node access before reading telemetry", async () => {
    const unauthenticated = fixture({ authenticated: false });
    expect((await unauthenticated.request()).status).toBe(401);
    expect(unauthenticated.queries).toHaveLength(0);
    const forbidden = fixture({ authorized: false });
    expect((await forbidden.request()).status).toBe(403);
    expect(forbidden.queries).toHaveLength(1);
  });

  test("returns JSON null for an authorized node without telemetry", async () => {
    const response = await fixture().request();
    expect(response.status).toBe(200);
    expect(await response.json()).toBeNull();
  });

  test("history retains its range and ascending order", async () => {
    const f = fixture();
    const now = new Date();
    const from = new Date(now.getTime() - 60_000).toISOString();
    const response = await f.request(`/telemetry?from=${from}&to=${now.toISOString()}&limit=3`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([]);
    const dialect = new PgDialect();
    expect(f.queries[1].order.map((part: any) => dialect.sqlToQuery(part).sql)).toEqual([
      '"telemetry"."received_at" asc',
    ]);
    const where = dialect.sqlToQuery(f.queries[1].where);
    expect(where.sql).toContain('"telemetry"."received_at" >=');
    expect(where.sql).toContain('"telemetry"."received_at" <');
    expect(f.queries[1].limit).toBe(3);
  });

  test("orders by received time and then id descending, independently of sequence", async () => {
    const older = {
      ...row,
      id: "00000000-0000-0000-0000-000000000003",
      seq: 999,
      receivedAt: new Date("2025-01-01T00:00:00Z"),
    };
    const tied = { ...row, id: "00000000-0000-0000-0000-000000000001", seq: 999 };
    const f = fixture({ records: [older, tied, row] });
    const response = await f.request();
    expect(response.status).toBe(200);
    expect((await response.json()).id).toBe(row.id);
    const dialect = new PgDialect();
    expect(f.queries[1].order.map((part: any) => dialect.sqlToQuery(part).sql)).toEqual([
      '"telemetry"."received_at" desc',
      '"telemetry"."id" desc',
    ]);
    expect(f.queries[1].limit).toBe(1);
    const where = dialect.sqlToQuery(f.queries[1].where);
    expect(where.sql).toContain('"auth_accounts"."is_active"');
    expect(where.sql).toContain('"nodes"."is_active"');
    expect(where.params).toContain("user-id");
    expect(where.params).toContain("node-1");
  });
});
