/**
 * Deletes contact-form messages that have been dealt with and are older than a retention period, so the inbox does
 * not keep strangers' names, emails and phone numbers forever.  npm run contacts:purge -- --days 365 [--dry-run]
 *
 * Only messages marked HANDLED or SPAM are removed. A message that is NEW or merely READ is never deleted automatically.
 * Each purge is written to the audit log. Donations, audit entries and published content are never touched here.
 */
import mongoose from "mongoose";
import { connectDatabase, disconnectDatabase } from "../src/config/database";
import { recordAudit } from "../src/modules/audit/audit.service";
import { ContactMessage } from "../src/modules/contact/contact.model";

const arg = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
};

async function main(): Promise<void> {
  const days = Number(arg("days") ?? 365);
  const dryRun = process.argv.includes("--dry-run");
  if (!Number.isInteger(days) || days < 30) {
    console.error("Usage: npm run contacts:purge -- --days 365 [--dry-run]   (days must be a whole number, at least 30)");
    process.exit(1);
  }
  const cutoff = new Date(Date.now() - days * 86_400_000);
  const filter = { status: mongoose.trusted({ $in: ["HANDLED", "SPAM"] }), createdAt: mongoose.trusted({ $lt: cutoff }) };

  await connectDatabase();
  try {
    const count = await ContactMessage.countDocuments(filter);
    if (dryRun || count === 0) {
      console.log(`${count} handled message(s) older than ${days} days${dryRun ? " (dry run: nothing deleted)" : ""}.`);
      return;
    }
    const { deletedCount } = await ContactMessage.deleteMany(filter);
    await recordAudit({ action: "CONTACT_MESSAGE_DELETED", targetType: "ContactMessage", metadata: { purged: deletedCount, olderThanDays: days } });
    console.log(`Deleted ${deletedCount} handled message(s) older than ${days} days.`);
  } finally {
    await disconnectDatabase();
  }
}

main().catch((err) => {
  console.error("Failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
