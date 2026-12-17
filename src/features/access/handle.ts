import { Elysia, t } from "elysia";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { requireAdmin, requireUser, type Authenticator } from "./auth";
import { AccessService } from "./service";

const accessParams = t.Object({
  userId: t.String({ format: "uuid" }),
  nodeId: t.String({ format: "uuid" }),
});

export function createAccessRouter(dependencies: {
  db: PostgresJsDatabase<any>;
  auth: Authenticator;
}) {
  const service = new AccessService(dependencies.db);
  const { auth } = dependencies;

  return new Elysia({ name: "access", prefix: "/access" })
    .get("/assignments", async ({ request }) => {
      await requireAdmin(auth, request);
      return service.listAssignments();
    })
    .get("/me/nodes", async ({ request }) => {
      const principal = await requireUser(auth, request);
      return service.listNodesForUser(principal.id);
    })
    .post(
      "/users/:userId/nodes/:nodeId",
      async ({ request, params, set }) => {
        await requireAdmin(auth, request);
        const result = await service.grant(params.userId, params.nodeId);
        set.status = result && "alreadyGranted" in result ? 200 : 201;
        return result;
      },
      { params: accessParams },
    )
    .delete(
      "/users/:userId/nodes/:nodeId",
      async ({ request, params }) => {
        await requireAdmin(auth, request);
        await service.revoke(params.userId, params.nodeId);
        return { revoked: true };
      },
      { params: accessParams },
    );
}
