import { Elysia } from "elysia";
import { db } from "./configs/db";
import { createAuthPlugin } from "./features/auth/handle";
import { AuthService } from "./features/auth/service";
import { createAccessRouter } from "./features/access/handle";
import { createNodesRouter } from "./features/nodes/handle";
import { createUsersRouter } from "./features/users/handle";
import { createTelemetryRouter } from "./features/telemetry/handle";
import { startTelemetryMqtt } from "./features/telemetry/mqtt";
import { createAlertsRouter } from "./features/alerts/handle";
import { createPresenceRouter } from "./features/presence/handle";
import { createControlRouter } from "./features/control/handle";

const auth = new AuthService(db);
const adminUsername = Bun.env.ADMIN_USERNAME;
const adminPassword = Bun.env.ADMIN_PASSWORD;
if (!adminUsername?.trim() || !adminPassword) {
  throw new Error("ADMIN_USERNAME and ADMIN_PASSWORD must be configured");
}
await auth.syncAdmin(adminUsername.trim(), adminPassword);
const { publisher } = startTelemetryMqtt(db);

const app = new Elysia()
  .group("/api", (api) =>
    api
      .use(createAuthPlugin({ authService: auth }))
      .use(createUsersRouter({ db, auth }))
      .use(createNodesRouter({ db, auth }))
      .use(createAccessRouter({ db, auth }))
      .use(createTelemetryRouter({ db, auth }))
      .use(createAlertsRouter({ db, auth }))
      .use(createPresenceRouter({ db, auth }))
      .use(createControlRouter({ db, auth, mqtt: publisher })),
  )
  .listen(Number(Bun.env.PORT ?? 3000));

console.log(`Elysia is running at ${app.server?.hostname}:${app.server?.port}`);
