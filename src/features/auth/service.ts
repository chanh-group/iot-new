import { createHash, randomBytes } from "node:crypto";
import { AUTH_ARGON2_OPTIONS, AUTH_SESSION_TTL_MS } from "../../constants";
import { and, eq, gt, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

import { authAccounts, authSessions, type AuthAccount } from "./schema";

export type AuthRole = "admin" | "user";
export type AuthPrincipal = Pick<AuthAccount, "id" | "username" | "role">;
type AuthDb = PostgresJsDatabase<any>;

const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");

export class AuthService {
  private readonly dummyPasswordHash = Bun.password.hash(
    randomBytes(32).toString("hex"),
    AUTH_ARGON2_OPTIONS,
  );

  constructor(private readonly db: AuthDb) {}

  async syncAdmin(username: string, password: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [admin] = await tx.select().from(authAccounts).where(eq(authAccounts.role, "admin"));
      const hash =
        admin && (await Bun.password.verify(password, admin.passwordHash))
          ? admin.passwordHash
          : await Bun.password.hash(password, AUTH_ARGON2_OPTIONS);

      if (!admin) {
        await tx.insert(authAccounts).values({ username, passwordHash: hash, role: "admin" });
        return;
      }

      if (admin.username !== username || admin.passwordHash !== hash) {
        await tx
          .update(authAccounts)
          .set({ username, passwordHash: hash })
          .where(eq(authAccounts.id, admin.id));
        await tx.delete(authSessions).where(eq(authSessions.accountId, admin.id));
      }
    });
  }

  async login(
    username: string,
    password: string,
  ): Promise<{ token: string; expiresAt: Date; principal: AuthPrincipal }> {
    const [account] = await this.db
      .select()
      .from(authAccounts)
      .where(sql`lower(${authAccounts.username}) = lower(${username})`);

    const passwordHash = account?.passwordHash ?? (await this.dummyPasswordHash);
    const passwordMatches = await Bun.password.verify(password, passwordHash);
    if (!account || !account.isActive || !passwordMatches) {
      throw new AuthError("Invalid credentials", 401);
    }

    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + AUTH_SESSION_TTL_MS);
    await this.db.insert(authSessions).values({
      accountId: account.id,
      tokenHash: tokenHash(token),
      expiresAt,
    });

    return {
      token,
      expiresAt,
      principal: { id: account.id, username: account.username, role: account.role },
    };
  }

  async authenticate(token: string | undefined): Promise<AuthPrincipal | undefined> {
    if (!token || token.length > 512) return undefined;
    const [session] = await this.db
      .select({ account: authAccounts })
      .from(authSessions)
      .innerJoin(authAccounts, eq(authSessions.accountId, authAccounts.id))
      .where(
        and(
          eq(authSessions.tokenHash, tokenHash(token)),
          gt(authSessions.expiresAt, new Date()),
          eq(authAccounts.isActive, true),
        ),
      );

    if (!session) return undefined;
    return {
      id: session.account.id,
      username: session.account.username,
      role: session.account.role,
    };
  }

  async revoke(token: string | undefined): Promise<void> {
    if (!token || token.length > 512) return;
    await this.db.delete(authSessions).where(eq(authSessions.tokenHash, tokenHash(token)));
  }

  async requirePrincipal(request: Request, role?: AuthRole): Promise<AuthPrincipal> {
    const authorization = request.headers.get("authorization");
    const match = authorization?.match(/^Bearer (?<token>[A-Za-z0-9_-]{40,128})$/);
    const principal = await this.authenticate(match?.groups?.token);
    if (!principal) {
      throw new AuthError("Unauthorized", 401);
    }
    if (role && principal.role !== role) {
      throw new AuthError("Forbidden", 403);
    }
    return principal;
  }
}

export class AuthError extends Error {
  constructor(
    message: string,
    readonly status: 401 | 403,
  ) {
    super(message);
    this.name = "AuthError";
  }
}
