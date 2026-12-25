import { cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { env } from "./env";

let app: App | undefined;

/**
 * Lazily initialises the Firebase Admin SDK (so tests and non-auth code never need credentials).
 * With FIREBASE_AUTH_EMULATOR_HOST set (development only) the SDK talks to the local emulator.
 */
export function getFirebaseAuth(): Auth {
  if (!app) {
    app =
      getApps()[0] ??
      initializeApp(
        env.FIREBASE_AUTH_EMULATOR_HOST
          ? { projectId: env.FIREBASE_PROJECT_ID }
          : {
              credential: cert({
                projectId: env.FIREBASE_PROJECT_ID,
                clientEmail: env.FIREBASE_CLIENT_EMAIL as string,
                // Hosting dashboards usually store the key with literal "\n" sequences.
                privateKey: (env.FIREBASE_PRIVATE_KEY as string).replace(/\\n/g, "\n"),
              }),
            },
      );
  }
  return getAuth(app);
}
