/**
 * One-time bootstrap of the first SUPER_ADMIN (there is no public registration).
 *   npm run admin:init -- --email you@example.org --name "Your Name"
 * Needs MONGODB_URI and the Firebase credentials in .env. Refuses to run if a SUPER_ADMIN already exists.
 */
import { connectDatabase, disconnectDatabase } from "../src/config/database";
import { createUserBody } from "../src/modules/users/user.validation";
import { User } from "../src/modules/users/user.model";
import { inviteUser } from "../src/modules/users/user.service";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

async function main(): Promise<void> {
  const parsed = createUserBody.safeParse({ email: arg("email"), name: arg("name"), role: "SUPER_ADMIN" });
  if (!parsed.success) {
    console.error('Usage: npm run admin:init -- --email you@example.org --name "Your Name"');
    process.exit(1);
  }

  await connectDatabase();
  try {
    if (await User.exists({ role: "SUPER_ADMIN" })) {
      console.error("A SUPER_ADMIN already exists. Use the dashboard (users:manage) to add administrators.");
      process.exit(1);
    }
    const user = await inviteUser(parsed.data, { actor: null });
    console.log(`Created SUPER_ADMIN ${user.email}.`);
    console.log("Next: open the admin login page, choose 'Forgot password' to set a password, verify the email,");
    console.log("then enrol SMS two-step verification (required for this role in production).");
  } finally {
    await disconnectDatabase();
  }
}

main().catch((err) => {
  console.error("Failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
