import { Elysia, t } from "elysia";
import { AuthError, type AuthService } from "./service";

export interface AuthPluginOptions {
  authService: AuthService;
  adminUsername?: string;
  adminPassword?: string;
}

export const createAuthPlugin = ({
  authService,
  adminUsername = Bun.env.ADMIN_USERNAME,
  adminPassword = Bun.env.ADMIN_PASSWORD,
}: AuthPluginOptions) => {
  if (!adminUsername?.trim() || !adminPassword) {
    throw new Error("ADMIN_USERNAME and ADMIN_PASSWORD must be configured");
  }

  const getBearerToken = (request: Request) => {
    const match = request.headers
      .get("authorization")
      ?.match(/^Bearer (?<token>[A-Za-z0-9_-]{40,128})$/);
    return match?.groups?.token;
  };

  return new Elysia({ name: "auth" })
    .decorate("authService", authService)

    .post(
      "/auth/login",
      async ({ body, status }) => {
        try {
          const session = await authService.login(body.username, body.password);
          return status(200, {
            token_type: "Bearer",
            access_token: session.token,
            expires_at: session.expiresAt.toISOString(),
            user: session.principal,
          });
        } catch (error) {
          if (error instanceof AuthError) return status(401, { error: "INVALID_CREDENTIALS" });
          throw error;
        }
      },
      {
        body: t.Object({
          username: t.String({ minLength: 1, maxLength: 128 }),
          password: t.String({ minLength: 1, maxLength: 1024 }),
        }),
      },
    )
    .post("/auth/logout", async ({ request, status }) => {
      const token = getBearerToken(request);
      if (!token) return status(401, { error: "UNAUTHORIZED" });
      await authService.revoke(token);
      return status(204);
    })
    .get("/auth/me", async ({ request, status }) => {
      const principal = await authService.authenticate(getBearerToken(request));
      if (!principal) return status(401, { error: "UNAUTHORIZED" });
      return principal;
    });
};
