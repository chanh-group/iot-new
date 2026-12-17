import { and, desc, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { authSessions } from "../auth/schema";
import { users } from "./schema";

type Database = PostgresJsDatabase<any>;
type PublicUser = Pick<typeof users.$inferSelect, "id" | "username" | "isActive" | "createdAt">;

export class UsersService {
  constructor(private readonly db: Database) {}

  async list(): Promise<PublicUser[]> {
    return this.db
      .select({
        id: users.id,
        username: users.username,
        isActive: users.isActive,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(eq(users.role, "user"))
      .orderBy(desc(users.createdAt));
  }

  async create(data: { username: string; password: string }): Promise<PublicUser> {
    const passwordHash = await Bun.password.hash(data.password, {
      algorithm: "argon2id",
      memoryCost: 19456,
      timeCost: 2,
    });
    const [user] = await this.db
      .insert(users)
      .values({ username: data.username, passwordHash, role: "user" })
      .returning({
        id: users.id,
        username: users.username,
        isActive: users.isActive,
        createdAt: users.createdAt,
      });
    return user;
  }

  async setPassword(id: string, password: string): Promise<boolean> {
    const passwordHash = await Bun.password.hash(password, {
      algorithm: "argon2id",
      memoryCost: 19456,
      timeCost: 2,
    });
    return this.db.transaction(async (tx) => {
      const [user] = await tx
        .update(users)
        .set({ passwordHash })
        .where(and(eq(users.id, id), eq(users.role, "user")))
        .returning({ id: users.id });
      if (!user) return false;
      await tx.delete(authSessions).where(eq(authSessions.accountId, id));
      return true;
    });
  }

  async setActive(id: string, isActive: boolean): Promise<PublicUser | undefined> {
    return this.db.transaction(async (tx) => {
      const [user] = await tx
        .update(users)
        .set({ isActive })
        .where(and(eq(users.id, id), eq(users.role, "user")))
        .returning({
          id: users.id,
          username: users.username,
          isActive: users.isActive,
          createdAt: users.createdAt,
        });
      if (!user) return undefined;
      if (!isActive) {
        await tx.delete(authSessions).where(eq(authSessions.accountId, id));
      }
      return user;
    });
  }
}
