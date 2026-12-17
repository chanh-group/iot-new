export const AUTH_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
export const AUTH_ARGON2_OPTIONS = {
  algorithm: "argon2id" as const,
  memoryCost: 19456,
  timeCost: 2,
};
