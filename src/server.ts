import { createApp } from "./app";
import { connectDatabase, disconnectDatabase } from "./config/database";
import { env } from "./config/env";
import { logger } from "./utils/logger";

async function main(): Promise<void> {
  if (env.NODE_ENV === "production" && !env.ENFORCE_MFA) {
    logger.warn("ENFORCE_MFA is off: privileged roles can sign in without SMS two-step verification");
  }
  if (env.NODE_ENV === "production" && env.TRUST_PROXY === 0) {
    // Behind a hosting provider's proxy every visitor would share one address, so the rate limits would hit everyone at once.
    logger.error("TRUST_PROXY is 0 in production. If the API runs behind a proxy or load balancer (Render, Railway, Cloudflare...), set TRUST_PROXY=1, or all visitors will share one rate limit");
  }
  await connectDatabase();
  const server = createApp().listen(env.PORT, () => logger.info({ port: env.PORT, env: env.NODE_ENV }, "API listening"));

  // Slightly above typical load-balancer idle timeouts to avoid spurious 502s.
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  let shuttingDown = false;
  const shutdown = (reason: string, exitCode = 0): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ reason }, "Shutting down");

    const force = setTimeout(() => {
      logger.error("Forced shutdown after timeout");
      process.exit(1);
    }, 10_000);
    force.unref();

    server.close(async (err) => {
      try {
        await disconnectDatabase();
      } catch (e) {
        logger.error({ err: e }, "Error while closing the database connection");
      }
      process.exit(err ? 1 : exitCode);
    });
  };

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("unhandledRejection", (reason) => {
    logger.error({ err: reason }, "Unhandled promise rejection");
    shutdown("unhandledRejection", 1);
  });
  process.on("uncaughtException", (err) => {
    logger.fatal({ err }, "Uncaught exception");
    shutdown("uncaughtException", 1);
  });
}

main().catch((err) => {
  logger.fatal({ err }, "Failed to start");
  process.exit(1);
});
