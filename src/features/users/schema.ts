import { authAccounts } from "../auth/schema";

export const users = authAccounts;
export type UserEntity = typeof users.$inferSelect;
