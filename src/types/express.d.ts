import type { AuthUser } from "../modules/auth/auth.types";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** Correlation ID set by the requestId middleware */
      id: string;
      /** Set by the authenticate middleware on protected routes */
      user?: AuthUser;
    }
  }
}
