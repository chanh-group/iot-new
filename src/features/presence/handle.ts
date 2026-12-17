import { Elysia, t } from "elysia";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { requireUser, type Authenticator } from "../access/auth";
import { PresenceService } from "./service";

export function createPresenceRouter(dependencies: {
  db: PostgresJsDatabase<any>;
  auth: Authenticator;
}) {
  const service = new PresenceService(dependencies.db);

  return new Elysia({ name: "presence", prefix: "/nodes" }).get(
    "/:nodeId/status",
    async ({ request, params }) => {
      const principal = await requireUser(dependencies.auth, request);
      return service.queryForUser(principal.id, params.nodeId);
    },
    { params: t.Object({ nodeId: t.String({ pattern: "^[a-z0-9-]+$" }) }) },
  );
}
