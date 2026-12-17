import { ROLE } from "./constants";
import { httpError } from "./errors";

export interface Principal {
  id: string;
  username: string;
  role: (typeof ROLE)[keyof typeof ROLE];
}

export interface Authenticator {
  requirePrincipal: (request: Request) => Promise<Principal>;
}

export const requireUser = async (auth: Authenticator, request: Request): Promise<Principal> => {
  try {
    return await auth.requirePrincipal(request);
  } catch (error) {
    if (error instanceof Error && "status" in error) {
      if (error.status === 401) httpError("UNAUTHORIZED");
      if (error.status === 403) httpError("FORBIDDEN");
    }
    throw error;
  }
};

export const requireAdmin = async (auth: Authenticator, request: Request): Promise<Principal> => {
  const principal = await requireUser(auth, request);
  if (principal.role !== ROLE.admin) {
    httpError("FORBIDDEN");
  }
  return principal;
};
