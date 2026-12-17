import { desc, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { mapDatabaseError } from "../access/errors";
import { nodes } from "./schema";

type Database = PostgresJsDatabase<any>;

export class NodesService {
  constructor(private readonly db: Database) {}

  async list() {
    return this.db.select().from(nodes).orderBy(desc(nodes.createdAt));
  }

  async create(data: { nodeId: string; name: string; description?: string }) {
    try {
      const [node] = await this.db
        .insert(nodes)
        .values({ nodeId: data.nodeId, name: data.name, description: data.description ?? null })
        .returning();
      return node;
    } catch (error) {
      mapDatabaseError(error);
    }
  }

  async update(
    id: string,
    data: { name?: string; description?: string | null; isActive?: boolean },
  ) {
    const [node] = await this.db
      .update(nodes)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(nodes.id, id))
      .returning();
    return node;
  }
}
