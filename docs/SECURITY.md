# Security

How the backend is protected, how that is checked, what is not covered, and what to do before and after launch.

## How it is checked
| Check | Command | What it proves |
|---|---|---|
| Static scan | `npm run security:scan` | No data-changing route is public unless reviewed; every protected route names a permission; sensitive actions demand a recent sign-in; every route with an `:id` is validated; no `eval`, shell, raw client input into the database, wildcard CORS, secrets in source, or direct `process.env` reads; `.env` is ignored |
| Route inventory | `npm run security:routes` | Rewrites [ROUTES.md](ROUTES.md) from the source: every endpoint and who may call it |
| Abuse tests | `npm test` (`tests/security.test.ts`) | Headers, CORS, hostile tokens and input, privilege escalation, error leakage, audit-log integrity, and a sweep that calls **every route in ROUTES.md** on the running app: protected ones refuse anonymous callers, public ones do not, and a read-only role is refused everywhere it should be |
| Feature tests | `npm test` | Roles, ownership, uploads, payments, immutability (see the other docs) |
| Dependencies | `npm audit --omit=dev --audit-level=high` | Known vulnerabilities in what runs in production (see below) |

Run the scan and the tests before every release. `npm run security:scan` needs no database.

## Controls by threat
| Threat | Control |
|---|---|
| Someone calls an admin endpoint | Every protected route runs `authenticate` (Firebase token verified, revocation checked, administrator re-read from the database on **every** request) then `authorize(permission)`. Role changes and deactivation apply at once. Unknown and deactivated accounts get the identical answer |
| Stolen password or session | One allowed administrator email (`ADMIN_ALLOWED_EMAILS`) and Google-only sign-in (`ADMIN_GOOGLE_ONLY`): no passwords exist to steal, and the Google account's 2-Step Verification is the second step. Sensitive actions (payment channels, verifying or exporting donations) need a sign-in from the last 5 minutes; sign-out ends every session |
| Privilege escalation | Roles come only from the database; clients cannot send `role`, `status`, `createdBy`, `collectedAmount`, `paymentStatus`...: strict schemas reject unknown fields. Nobody can change their own role; the last super administrator cannot be demoted by themselves |
| NoSQL injection and prototype pollution | Request bodies containing `$` keys, dotted keys, `__proto__`, `constructor` or deep nesting are rejected; the query parser is flat; Mongoose `sanitizeFilter` is on; search text is regex-escaped; server-built operators are explicitly trusted |
| Cross-site request forgery | No cookies are read or set; only an `Authorization` header authenticates, which a forged form cannot add. CORS allows only the website's exact origin, without credentials |
| Cross-site scripting | The API returns JSON only. Content is stored as plain text (HTML is rejected), so nothing stored can become script. The frontend renders text through React |
| Payment fraud | A donation is verified only when the payment gateway confirms it to the server, with matching id, amount and currency; one payment verifies one donation; status, totals and audit entry change in one transaction; records are immutable; callbacks are harmless to forge ([DONATIONS.md](DONATIONS.md)) |
| Malicious uploads | File type read from the bytes; SVG, scripts and executables refused; size limits; random storage names; one owner per file ([MEDIA.md](MEDIA.md)) |
| Overload and abuse | Global per-IP rate limit; stricter limits on sign-in, contact, checkout and uploads; 100 KB JSON limit; page size capped at 100; upload and video limits |
| Information leaks | Generic errors (no stack, query or database text); production hides all 5xx detail; public responses exclude personal data; logs redact tokens, cookies, emails and phones |
| Tampering with records | Audit log refuses every update and delete; donations are immutable; the database user should be limited (below) |
| Supply chain | Exact dependency versions in `package.json`; commit `package-lock.json` and install with `npm ci`; audit before release |

## Accepted limits and open risks
- **Rate limits are per server process.** With one server this is fine. With several servers each keeps its own count, so an attacker gets that many times the allowance. Run **one instance** at first, or add a shared Redis store before scaling.
- **No malware scanning** of uploaded PDFs. Only images and PDFs are allowed, and they are served from Cloudinary, not from this server.
- **Last-super-administrator race.** Two simultaneous demotions of the last two super administrators could both succeed. It needs two super administrators acting in the same instant, so it is rare, but it is not closed.
- **Log content.** Logs redact tokens, cookies, emails and phones, but the message of an unexpected *database* error can contain a value (for example a duplicate email). Restrict who can read the logs and keep retention short.
- **One account is a single point of failure, in both directions.** Anyone who gets into the foundation's Google account can do everything, including seeing donor details and the payment records; and if that account is lost, so is access. The server cannot see whether the Google account has 2-Step Verification, so it relies on you to keep it on. Follow "Protect the Google account" in [AUTH.md](AUTH.md): passkey or security key, printed backup codes, foundation-owned recovery email and phone.
- **SSLCommerz field names** were written from its public documentation and are unverified against the live service until you run the sandbox test.
- **No web-application firewall or DDoS protection** in the application. Use the hosting provider's or a CDN's protection.
- **Admin screens are minimal.** Most content management is done through the API; each route is protected as described above.
- **Backups and restore** are a deployment task (Phase 9). Until a restore has been tested, treat backups as unproven.

## Before launch (in this order)
1. `npm ci && npm run typecheck && npm test && npm run security:scan` all pass on a clean checkout.
2. `npm audit --omit=dev --audit-level=high` shows nothing, or each item is understood and recorded here.
3. Secrets are set in the host's secret store, **not** in files: Firebase service account, Cloudinary secret, SSLCommerz password, SMTP password, database URL. Anything that was ever pasted into chat, email or a screenshot is rotated.
4. `NODE_ENV=production` and **`TRUST_PROXY=1`** (behind Render or any proxy; without it every visitor shares one rate limit, and the API logs an error at start-up); `FRONTEND_URL` is exactly the website's https origin; `API_PUBLIC_URL` is the API's https origin.
5. MongoDB Atlas: network access limited to the host (not 0.0.0.0/0 if the host has fixed addresses); a dedicated database user with read/write only on this database. If possible give that user **insert and find only** on the `auditlogs` collection (a custom role), so the audit trail stays append-only even if the server is compromised.
6. Firebase: **only Google** enabled (Email/Password and phone disabled); authorized domains limited to the site. Backend `.env`: `ADMIN_ALLOWED_EMAILS` set to the one administrator email and `ADMIN_GOOGLE_ONLY=true`. The Google account has 2-Step Verification on (passkey or security key), printed backup codes and foundation-owned recovery details.
7. SSLCommerz: sandbox test passed; live credentials in the secret store; IPN URL set.
8. Create the first super administrator (`npm run admin:init`), sign in, and confirm `/admin` works; then confirm a VIEWER sees no donation figures.
9. Make one small real donation and check it appears, and that the totals and reconciliation report agree.
10. Backups on, and a restore tested once.
11. Alerts: error rate, health check failing, and a daily look at `GET /donations/reports` (reconciliation) and the dashboard's "pending over 24 hours".

## If something goes wrong
- **A password or token may be exposed:** sign the person out everywhere (`POST /users/:id/revoke-sessions`, or Firebase console), reset their password, review the audit log for their actions (`GET /audit-logs`).
- **An administrator account is misused:** deactivate it (`PATCH /users/:id/deactivate`): the next request is refused. Review what it did in the audit log.
- **A secret leaked (Firebase key, Cloudinary secret, SSLCommerz password, database URL):** rotate it at the provider, update the host's secret store, redeploy, then look for unusual activity at that provider.
- **Payments look wrong:** `GET /donations/reports` shows reconciliation drift; compare with the SSLCommerz merchant panel; use `PATCH /donations/:id/verify` to re-ask the gateway for any pending donation. Do not edit records by hand.
- **Active attack:** lower the rate limits or block the address at the host or CDN, and consider disabling checkout by removing the gateway credentials (checkout then answers 503 and nothing else is affected).
- Keep a short written record of each incident: what happened, when, what was done.

## Reporting a vulnerability
Publish a contact address for security reports (for example security@ the foundation's domain) and answer reports promptly. Do not publish details of a vulnerability until it is fixed.
