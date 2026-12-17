import { Elysia, t } from "elysia";
import { requireAdmin, type Authenticator } from "../access/auth";
import { httpError } from "../access/errors";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { UsersService } from "./service";

const idParams = t.Object({ id: t.String({ format: "uuid" }) });

export function createUsersRouter(dependencies: {
  db: PostgresJsDatabase<any>;
  auth: Authenticator;
}) {
  const service = new UsersService(dependencies.db);
  const { auth } = dependencies;

  return new Elysia({ name: "users", prefix: "/users" })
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
          username: t.String({ minLength: 1, maxLength: 64, pattern: "^[a-zA-Z0-9_.-]+$" }),
          password: t.String({ minLength: 8, maxLength: 128 }),
        }),
      },
    )
    .patch(
      "/:id/password",
      async ({ request, params, body }) => {
        await requireAdmin(auth, request);
        const changed = await service.setPassword(params.id, body.password);
        if (!changed) httpError("USER_NOT_FOUND");
        return { passwordChanged: true };
      },
      {
        params: idParams,
        body: t.Object({ password: t.String({ minLength: 8, maxLength: 128 }) }),
      },
    )
    .patch(
      "/:id/active",
      async ({ request, params, body }) => {
        await requireAdmin(auth, request);
        const user = await service.setActive(params.id, body.isActive);
        if (!user) httpError("USER_NOT_FOUND");
        return user;
      },
      {
        params: idParams,
        body: t.Object({ isActive: t.Boolean() }),
      },
    );
}
