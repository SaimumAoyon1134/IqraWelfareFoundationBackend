# Authentication and authorization (Phase 2)

**Design: Firebase proves WHO someone is. This API decides WHETHER they are an administrator and WHAT they may do.**
Roles, permissions, activation and the audit log live in MongoDB. Firebase holds passwords, password-reset emails and SMS two-step verification.

## Sign-in flow
1. The admin signs in on the frontend with the Firebase web SDK (email + password, then an SMS code if enrolled).
2. The frontend calls `POST /api/v1/auth/session` with `Authorization: Bearer <Firebase ID token>`. The API verifies the token (signature, issuer, audience, expiry, **and revocation**), then checks the database: verified email, an admin record, active account, SMS two-step for privileged roles. The attempt is audited.
3. Every later request sends the same bearer token (the Firebase SDK refreshes it hourly). `authenticate` re-checks the database on each call, so role changes and deactivation apply **immediately**, not at token expiry.
4. Sensitive actions (managing administrators) also require a **recent sign-in** (under 5 minutes). Otherwise the API answers `401` with code `REAUTH_REQUIRED`.

There is no public registration. Anyone can create a Firebase account, but without an admin record in this database every call is refused (`403 ACCESS_DENIED`).

## Error codes the frontend must handle
| HTTP | `code` | Meaning | Frontend action |
|---|---|---|---|
| 401 | (none) | Missing/invalid/expired/revoked token | Sign in again |
| 401 | `REAUTH_REQUIRED` | Token is valid but the sign-in is old | Ask for the password again, retry |
| 403 | `ACCESS_DENIED` | No admin record **or** deactivated (deliberately identical) | Show "Access denied" |
| 403 | `EMAIL_NOT_VERIFIED` | Email not verified in Firebase | Offer "send verification email" |
| 403 | `MFA_REQUIRED` | Role needs SMS two-step and the sign-in had none | Enrol / complete SMS verification, sign in again |
| 403 | (none) | Signed in, but lacks the permission | Hide/disable the feature |

## Endpoints
| Method | Path | Permission | Notes |
|---|---|---|---|
| POST | /auth/session | token only | Rate-limited, audited. Call once after Firebase sign-in |
| GET | /auth/me | signed in | Own profile + permission list |
| POST | /auth/logout | signed in | Revokes all of the caller's sessions (Firebase revokes per user) |
| GET | /users, /users/:id | users:manage | Search, filter by role/active, pagination |
| POST | /users | users:manage + recent sign-in | Invite an administrator |
| PATCH | /users/:id | users:manage + recent sign-in | Change name; role change also needs `roles:manage` |
| PATCH | /users/:id/activate, /deactivate | users:manage + recent sign-in | Deactivate disables the Firebase account and revokes sessions |
| POST | /users/:id/revoke-sessions | users:manage + recent sign-in | Force sign-out everywhere |
| GET | /audit-logs | audit:read | Filter by action, actor, date range |

Not provided on purpose: deleting administrators (history must stay attributable), editing or deleting audit entries.

## Roles
| Role | Can |
|---|---|
| SUPER_ADMIN | Everything, including administrators, roles, donations and the audit log |
| ADMIN | All content incl. publishing; no finance, no user management |
| EDITOR | Create and edit drafts; no publish, no delete, no finance |
| FINANCE_ADMIN | Donations, campaigns, finance dashboard; read-only projects |
| VIEWER | Read-only content and dashboard |

Routes check **permissions** (`authorize("news:publish")`), never role names. The matrix is in `src/constants/permissions.ts` and is unit-tested.

## Firebase setup (one time)
1. Create a project at console.firebase.google.com. Enable **Authentication > Sign-in method > Email/Password**.
2. SMS two-step verification: in Authentication > Sign-in method > **SMS Multi-factor Authentication**. This needs the upgrade to **Identity Platform** and a billing account. Check the current requirements and SMS pricing for Bangladesh in the console, and test delivery on Grameenphone, Robi and Banglalink numbers.
3. Protect the SMS feature from abuse: restrict allowed SMS regions to Bangladesh (+880), keep reCAPTCHA/App Check on, and set a billing alert.
4. Enable **email enumeration protection** if offered, and block public sign-up if your plan allows it (not required for safety, see above).
5. Authentication > Settings > **Authorized domains**: add your frontend domain.
6. Project settings > Service accounts > **Generate new private key**. Put `project_id`, `client_email`, `private_key` into `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` as host secrets. Never commit the JSON file.

## Creating the first SUPER_ADMIN
```bash
npm run admin:init -- --email you@example.org --name "Your Name"
```
It refuses to run if a SUPER_ADMIN already exists. Then on the admin login page: **Forgot password** > set a password (check the email is verified) > enrol SMS two-step verification (required for this role when `ENFORCE_MFA=true`). New administrators added later follow the same steps.

## Adding more administrators
- **From the server (works today):** `npm run admin:invite -- --email person@example.org --name "Full Name" --role EDITOR`. Roles: SUPER_ADMIN, ADMIN, EDITOR, FINANCE_ADMIN, VIEWER. It needs the same `.env` as the API. The person then opens `/admin/login`, chooses **Forgot password, or first-time setup**, and sets a password.
- **Through the API:** a signed-in SUPER_ADMIN (with a recent sign-in) calls `POST /users` with `{ email, name, role }`. The website has no screen for this yet.
- Change a role, deactivate or sign out someone with `PATCH /users/:id`, `PATCH /users/:id/deactivate`, `POST /users/:id/revoke-sessions`.

## Differences from the original specification
| Spec item | What happens with Firebase |
|---|---|
| Short-lived JWT + refresh-token cookie with rotation and reuse detection | Firebase ID tokens (1 hour) and Firebase-managed refresh tokens replace them. No cookie, so no CSRF surface on this API. Revocation is checked on every request. |
| Own password hashing (Argon2/bcrypt) | Firebase stores and hashes passwords; this database never sees them |
| Password change / reset through email | Done by Firebase on the client (`updatePassword`, `sendPasswordResetEmail`). No backend endpoint needed |
| Failed-login monitoring, lockout | Firebase throttles repeated failures itself, but the API cannot see failed password attempts. The API audits every denied session attempt and rate-limits `/auth/session` |
| Session management | `revoke-sessions` ends all sessions of a user. Firebase has no per-device list |
| Own SMS/OTP | SMS second factor via Firebase |

## Security notes
- **Pre-hijacking defence:** when inviting an email that already has an *unverified* Firebase account, that account is deleted and recreated, so only the real mailbox owner can set a password.
- **Email must be verified** before any admin access. Sign-in with an unverified email never works.
- **Enumeration:** unknown and deactivated accounts get the same response; the true reason is only in the audit log.
- **Audit log** is append-only through the application. For real immutability, give the API's database user insert/find rights only on that collection.
- **Audit retention:** denied attempts store the claimed email and IP. Decide a retention period (for example 12 months) and purge with a privileged maintenance job.
- Mongoose runs with `sanitizeFilter`. Server-built `$` operators must be wrapped in `mongoose.trusted(...)`, or they silently stop working. See `user.service.ts` and `audit.service.ts`.
- The rate limiter is in-memory per instance.

## One administrator, signing in with Google (this foundation's setup)
The site is run by a single administrator account. In this setup:
- The account holds the **SUPER_ADMIN** role, which includes every permission. The other roles still exist in the code but are never assigned, so nothing in the site depends on them.
- `ADMIN_ALLOWED_EMAILS=welfarefoundationiqra@gmail.com` means **no other email can ever sign in as an administrator or be created as one**, even if somebody adds a record to the database or tries `POST /users` or `npm run admin:invite`. A mismatch gets the same "Access denied" as an unknown account.
- `ADMIN_GOOGLE_ONLY=true` means the server accepts **only Google sign-in** (password and phone sign-ins are refused). The Google account's own 2-Step Verification is then the second step, so the SMS step is not required. This is only as strong as that Google account, so protect it (below).

### Set it up
1. Backend `.env`: set the two lines above (they are in `.env.example`).
2. Create the account once: `npm run admin:init -- --email welfarefoundationiqra@gmail.com --name "Iqra Welfare Foundation"`.
3. Firebase console, **Authentication > Sign-in method**: enable **Google**, and **disable Email/Password** (nobody needs a password, and a disabled method cannot be attacked).
4. Frontend `.env`: the four `VITE_FIREBASE_*` values. Leave `VITE_ADMIN_PASSWORD_LOGIN` off.
5. Open `/admin/login`, press **Continue with Google**, choose that account.

### Protect the Google account (this is now the key to the whole site)
- Turn on **2-Step Verification** for welfarefoundationiqra@gmail.com, preferably with a **passkey or a hardware security key**, not only SMS. Consider Google's **Advanced Protection Program**.
- Keep the **backup codes** printed and stored somewhere safe and separate from the phone.
- Set a **recovery email and phone** that belong to the foundation, not to one person.
- Do not share the password or sign in on shared computers. Anyone with this Google account can do everything on the site, including seeing donor details.
- Write down who in the foundation holds the recovery details, and what happens if that person leaves.

### If access is lost
Recover the Google account through Google first. If the foundation must move to a different Google account: change `ADMIN_ALLOWED_EMAILS` to the new address, then on the server run `npm run admin:invite -- --email NEW@gmail.com --name "Name" --role SUPER_ADMIN`, sign in as the new account, and deactivate the old record. This needs access to the server settings, which is why they must also be safeguarded.

