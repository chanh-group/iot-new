import { Elysia, t } from "elysia";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { requireAdmin, type Authenticator } from "../access/auth";
import { httpError } from "../access/errors";
import { NodesService } from "./service";

const idParams = t.Object({ id: t.String({ format: "uuid" }) });

export function createNodesRouter(dependencies: {
  db: PostgresJsDatabase<any>;
  auth: Authenticator;
}) {
  const service = new NodesService(dependencies.db);
  const { auth } = dependencies;

  return new Elysia({ name: "nodes", prefix: "/nodes" })
    .get("/", async ({ request }) => {
      await requireAdmin(auth, request);
      return service.list();
    })
    .post(
      "/",
      async ({ request, body, set }) => {
        await requireAdmin(auth, request);
        set.status = 201;
        return service.create(body);
      },
      {
        body: t.Object({
          nodeId: t.String({ minLength: 1, maxLength: 128, pattern: "^[a-z0-9-]+$" }),
          name: t.String({ minLength: 1, maxLength: 128 }),
          description: t.Optional(t.String({ maxLength: 2000 })),
        }),
      },
    )
    .patch(
      "/:id",
      async ({ request, params, body }) => {
        await requireAdmin(auth, request);
        const node = await service.update(params.id, body);
        if (!node) httpError("NODE_NOT_FOUND");
        return node;
      },
      {
        params: idParams,
        body: t.Object({
          name: t.Optional(t.String({ minLength: 1, maxLength: 128 })),
          description: t.Optional(t.Union([t.String({ maxLength: 2000 }), t.Null()])),
          isActive: t.Optional(t.Boolean()),
        }),
      },
    );
}
