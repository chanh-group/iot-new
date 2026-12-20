export const ROLE = {
  admin: "admin",
  user: "user",
} as const;

export const ERROR_STATUS = {
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  USER_NOT_FOUND: 404,
  NODE_NOT_FOUND: 404,
  ACCESS_NOT_FOUND: 404,
  COMMAND_NOT_FOUND: 404,
  CONFIG_NOT_FOUND: 404,
  CONFLICT: 409,
} as const;

export type FeatureError = keyof typeof ERROR_STATUS;
