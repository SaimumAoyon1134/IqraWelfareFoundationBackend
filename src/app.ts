import compression from "compression";
import cors from "cors";
import express, { type Express, type Request, type Response } from "express";
import helmet from "helmet";
import morgan from "morgan";
import { corsOptions } from "./config/cors";
import { connectDatabase, isDatabaseConnected } from "./config/database";
import { env } from "./config/env";
import { API_PREFIX } from "./constants";
import { errorHandler, notFound } from "./middlewares/errorHandler";
import { apiLimiter } from "./middlewares/rateLimiter";
import { requestId } from "./middlewares/requestId";
import { rejectUnsafePayload } from "./middlewares/sanitize";
import apiRouter from "./routes";
import healthRoutes from "./routes/health.routes";
import { logger } from "./utils/logger";

morgan.token("id", (req) => (req as Request).id);
// Log the path only: query strings can carry tokens or personal data.
morgan.token("safe-url", (req) => (req.url ?? "").split("?")[0] ?? "");

/** Builds the Express app without starting it or touching the database (keeps tests simple). */
export function createApp(): Express {
  const app = express();

  app.disable("x-powered-by");
  if (env.TRUST_PROXY > 0) app.set("trust proxy", env.TRUST_PROXY);
  app.set("query parser", "simple"); // no nested query objects: `?a[$ne]=1` stays a plain string key

  app.use(requestId);
  app.use(helmet());
  // The payment gateway sends the donor's browser (and its own server) to /donations/gateway/*. Those requests carry the
  // gateway's Origin, which is not ours, so they are exempt from the browser-origin allowlist. They are still validated,
  // rate-limited, and verified with the gateway before they change anything.
  const corsMiddleware = cors(corsOptions);
  app.use((req, res, next) => (req.path.startsWith(`${API_PREFIX}/donations/gateway/`) ? next() : corsMiddleware(req, res, next)));
  app.use(compression());
  app.use(
    morgan(":id :method :safe-url :status :res[content-length] - :response-time ms", {
      stream: { write: (line) => logger.info(line.trim()) },
      skip: () => env.NODE_ENV === "test",
    }),
  );
  app.use(express.json({ limit: "100kb" }));
  app.use(rejectUnsafePayload);

  // Health first: monitors must never be rate-limited.
  app.use(`${API_PREFIX}/health`, healthRoutes);
  app.use(API_PREFIX, apiLimiter, apiRouter);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}

let serverlessApp: Express | undefined;
let connecting: Promise<void> | undefined;

/**
 * Entry point for Vercel, which imports this file and calls its default export for each request (server.ts never runs there).
 * The app and the database connection are created on first use and reused while the instance stays warm.
 */
export default async function handler(req: Request, res: Response): Promise<void> {
  serverlessApp ??= createApp();
  if (!isDatabaseConnected()) {
    connecting ??= connectDatabase().finally(() => {
      connecting = undefined; // a failed attempt is retried by the next request
    });
    try {
      await connecting;
    } catch (err) {
      // Carry on: the health check then reports 503, and other routes answer through the normal error handler.
      logger.error({ err }, "Could not connect to the database");
    }
  }
  serverlessApp(req, res);
}
