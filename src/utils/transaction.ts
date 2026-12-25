import mongoose, { type ClientSession } from "mongoose";
import { logger } from "./logger";

/**
 * Runs `fn` in a MongoDB transaction (all changes commit together or none do). Transient conflicts are retried.
 * Transactions need a replica set: MongoDB Atlas always is one; for a local MongoDB start it with --replSet.
 */
export async function runInTransaction<T>(fn: (session: ClientSession) => Promise<T>): Promise<T> {
  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } catch (err) {
    if (/replica set|Transaction numbers/i.test(String((err as Error)?.message))) {
      logger.fatal("MongoDB transactions need a replica set. Use MongoDB Atlas, or start local MongoDB with --replSet.");
    }
    throw err;
  } finally {
    await session.endSession();
  }
}
