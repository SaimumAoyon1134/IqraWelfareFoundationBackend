/**
 * Marks checkouts that nobody completed (PENDING for over 24 hours) as FAILED (EXPIRED).
 * A late confirmation from the payment gateway can still verify them. Run daily: npm run donations:expire
 */
import { connectDatabase, disconnectDatabase } from "../src/config/database";
import { expireStalePending } from "../src/modules/donations/donation.service";

async function main(): Promise<void> {
  await connectDatabase();
  try {
    console.log(`Expired ${await expireStalePending()} unpaid checkout(s).`);
  } finally {
    await disconnectDatabase();
  }
}

main().catch((err) => {
  console.error("Failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
