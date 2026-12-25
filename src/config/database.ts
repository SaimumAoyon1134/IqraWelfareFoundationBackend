import mongoose from "mongoose";
import { env } from "./env";
import { logger } from "../utils/logger";

// Query-safety defaults, applied before any model is compiled:
//  - sanitizeFilter wraps user-supplied `$` operators so they are treated as literals
//  - strictQuery drops filter keys that are not in the schema
mongoose.set("sanitizeFilter", true);
mongoose.set("strictQuery", true);

let listenersAttached = false;

export async function connectDatabase(): Promise<void> {
  if (!listenersAttached) {
    mongoose.connection.on("connected", () => logger.info("MongoDB connected"));
    mongoose.connection.on("disconnected", () => logger.warn("MongoDB disconnected"));
    mongoose.connection.on("error", (err) => logger.error({ err }, "MongoDB connection error"));
    listenersAttached = true;
  }
  await mongoose.connect(env.MONGODB_URI, {
    serverSelectionTimeoutMS: 10_000,
    maxPoolSize: 10,
    // In production, build indexes deliberately (migration/script), not on every boot.
    autoIndex: env.NODE_ENV !== "production",
    appName: "iqra-welfare-api",
  });
}

export async function disconnectDatabase(): Promise<void> {
  await mongoose.disconnect();
}

/** readyState 1 === connected */
export const isDatabaseConnected = (): boolean => mongoose.connection.readyState === 1;
