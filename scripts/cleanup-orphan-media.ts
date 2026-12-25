/**
 * Deletes uploads that were never used: files not attached to any content within 24 hours and unfinished
 * video-upload slots older than 2 hours. Run it daily (cron / scheduled job):  npm run media:cleanup
 */
import { connectDatabase, disconnectDatabase } from "../src/config/database";
import { cleanupOrphans } from "../src/modules/media/media.service";

async function main(): Promise<void> {
  await connectDatabase();
  try {
    const removed = await cleanupOrphans();
    console.log(`Removed ${removed} unused upload(s).`);
  } finally {
    await disconnectDatabase();
  }
}

main().catch((err) => {
  console.error("Cleanup failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
