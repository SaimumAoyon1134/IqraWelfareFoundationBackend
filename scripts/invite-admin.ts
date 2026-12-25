/**
 * Adds an administrator from the server. For whoever operates the server (it needs the same .env as the API).
 *   npm run admin:invite -- --email person@example.org --name "Full Name" --role EDITOR
 * Roles: SUPER_ADMIN, ADMIN, EDITOR, FINANCE_ADMIN, VIEWER.
 * It creates the sign-in account at Firebase and the administrator record here, and writes an audit entry.
 * The person then opens /admin/login, chooses "Forgot password, or first-time setup", and sets a password.
 */
import { ROLES } from "../src/constants/permissions";
import { connectDatabase, disconnectDatabase } from "../src/config/database";
import { createUserBody } from "../src/modules/users/user.validation";
import { inviteUser } from "../src/modules/users/user.service";

const arg = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
};

async function main(): Promise<void> {
  const parsed = createUserBody.safeParse({ email: arg("email"), name: arg("name"), role: arg("role") });
  if (!parsed.success) {
    console.error('Usage: npm run admin:invite -- --email person@example.org --name "Full Name" --role EDITOR');
    console.error(`Roles: ${ROLES.join(", ")}`);
    process.exit(1);
  }
  await connectDatabase();
  try {
    const user = await inviteUser(parsed.data, { actor: null });
    console.log(`Added ${user.email} as ${user.role}.`);
    console.log("Next: they open /admin/login, choose 'Forgot password, or first-time setup', and set a password.");
    if (user.role === "SUPER_ADMIN" || user.role === "FINANCE_ADMIN") {
      console.log("This role also needs SMS two-step verification where ENFORCE_MFA is on (the default in production).");
    }
  } finally {
    await disconnectDatabase();
  }
}

main().catch((err) => {
  console.error("Failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
