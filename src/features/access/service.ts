import { and, desc, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { ROLE } from "./constants";
import { httpError, mapDatabaseError } from "./errors";
import { authSessions } from "../auth/schema";
import { nodes } from "../nodes/schema";
import { users } from "../users/schema";
import { userNodeAccess } from "./schema";

type Database = PostgresJsDatabase<any>;

export class AccessService {
  constructor(private readonly db: Database) {}

  async listAssignments() {
    return this.db
      .select({
        userId: users.id,
        username: users.username,
        userIsActive: users.isActive,
        nodeId: nodes.id,
        nodeName: nodes.name,
        nodeIsActive: nodes.isActive,
        grantedAt: userNodeAccess.grantedAt,
      })
      .from(userNodeAccess)
      .innerJoin(users, eq(userNodeAccess.userId, users.id))
      .innerJoin(nodes, eq(userNodeAccess.nodeId, nodes.id))
      .where(eq(users.role, ROLE.user))
      .orderBy(desc(userNodeAccess.grantedAt));
  }

  async listNodesForUser(userId: string) {
    const [user] = await this.db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, userId), eq(users.role, ROLE.user), eq(users.isActive, true)));
    if (!user) httpError("FORBIDDEN");

    return this.db
      .select({
        id: nodes.id,
        nodeId: nodes.nodeId,
        name: nodes.name,
        description: nodes.description,
        isActive: nodes.isActive,
      })
      .from(userNodeAccess)
      .innerJoin(nodes, eq(userNodeAccess.nodeId, nodes.id))
      .where(and(eq(userNodeAccess.userId, userId), eq(nodes.isActive, true)));
  }

  async grant(userId: string, nodeId: string) {
    const [[user], [node]] = await Promise.all([
      this.db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.id, userId), eq(users.role, ROLE.user), eq(users.isActive, true))),
      this.db
        .select({ id: nodes.id })
        .from(nodes)
        .where(and(eq(nodes.id, nodeId), eq(nodes.isActive, true))),
    ]);
    if (!user) httpError("USER_NOT_FOUND");
    if (!node) httpError("NODE_NOT_FOUND");

    try {
      const [access] = await this.db
        .insert(userNodeAccess)
        .values({ userId, nodeId })
        .onConflictDoNothing()
        .returning();
      return access ?? { userId, nodeId, alreadyGranted: true };
    } catch (error) {
      mapDatabaseError(error);
    }
  }

  async revoke(userId: string, nodeId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [access] = await tx
        .delete(userNodeAccess)
        .where(and(eq(userNodeAccess.userId, userId), eq(userNodeAccess.nodeId, nodeId)))
        .returning({ userId: userNodeAccess.userId });
      if (!access) httpError("ACCESS_NOT_FOUND");
      await tx.delete(authSessions).where(eq(authSessions.accountId, userId));
    });
  }
}
