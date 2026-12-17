import { Elysia, status, t } from "elysia";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { requireUser, type Authenticator } from "../access/auth";
import { AlertsService } from "./service";

export function createAlertsRouter(dependencies: {
  db: PostgresJsDatabase<any>;
  auth: Authenticator;
}) {
  const service = new AlertsService(dependencies.db);

  return new Elysia({ name: "alerts", prefix: "/nodes" }).get(
    "/:nodeId/alerts",
    async ({ request, params, query }) => {
      const principal = await requireUser(dependencies.auth, request);
      const limit = query.limit === undefined ? 100 : Number(query.limit);
      if (!Number.isInteger(limit) || limit < 1 || limit > 1000) {
        return status(400, { error: "INVALID_ALERTS_QUERY" });
      }
      return service.listForUser(principal.id, params.nodeId, limit);
    },
    {
      params: t.Object({ nodeId: t.String({ pattern: "^[a-z0-9-]+$" }) }),
      query: t.Object({ limit: t.Optional(t.String()) }),
    },
  );
}
