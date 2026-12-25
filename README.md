# Iqra Welfare Foundation: Backend API

Node.js · Express 5 · TypeScript · MongoDB (Mongoose). Security-first REST API for the foundation website and its admin dashboard.

> **Status: Phase 9 of 9 (deployment kit done).** To launch, follow [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md); to run the site afterwards, [docs/OPERATIONS.md](docs/OPERATIONS.md).

## Quick start
```bash
npm install
cp .env.example .env        # then fill in the secrets (see below)
npm run dev                 # http://localhost:5000/api/v1/health
npm run typecheck
npm test
```
Requires Node 22+ and MongoDB **as a replica set** (donations use transactions): a free MongoDB Atlas cluster is one; for local MongoDB start it with `--replSet` (see docs/DONATIONS.md).

### Firebase (administrator sign-in)
Administrators sign in with Firebase; this API verifies their token and applies roles from MongoDB. Setup steps, the first-admin command and the frontend contract are in **[docs/AUTH.md](docs/AUTH.md)**. For local work without a Firebase project, use the Auth emulator and set `FIREBASE_AUTH_EMULATOR_HOST` (refused in production).
The app refuses to start if a required variable is missing, the Firebase credentials are malformed, or (in production) `FRONTEND_URL` is not https or the emulator is configured. Error messages name the variable but never print its value.

### MongoDB
- Local: `MONGODB_URI=mongodb://127.0.0.1:27017/iqra_welfare`
- Atlas: create a cluster, add a database user, allow your server's IP, and use the `mongodb+srv://...` string.

## Structure
```
src/
  config/        env (validated), database, cors, firebase
  middlewares/   authenticate, authorize, requestId, sanitize, validateRequest, rateLimiter, errorHandler
  modules/       feature modules: auth, users, audit, content (shared engine), news, events, activities,
                 projects, notices, organizational-members, history, contact, payment-channels,
                 media (uploads + registry), gallery, videos, campaigns, donations, dashboard
  routes/        versioned router + health
  services/      identity (Firebase), health
  utils/         AppError, logger, response, safeKeys, text, slug, localized, media, pagination, validators
  types/         shared types (API envelope, Express augmentation)
  app.ts         builds the Express app (no side effects: easy to test)
  server.ts      connects to MongoDB, listens, graceful shutdown
tests/           vitest + supertest (+ in-memory MongoDB, mocked identity provider)
docs/            AUTH.md, CONTENT.md, MEDIA.md, DONATIONS.md, DASHBOARD.md, SECURITY.md, ROUTES.md, DATA_RETENTION.md, DEPLOYMENT.md, OPERATIONS.md, FRONTEND_COMPATIBILITY.md
scripts/         backup-db.sh, restore-db.sh, create-super-admin.ts, cleanup-orphan-media.ts, expire-pending-donations.ts, invite-admin.ts, purge-contact-messages.ts, security-scan.mjs
```
Layering rule: routes define endpoints, controllers handle HTTP only, services hold business logic, models define schemas.

## Response format
```json
{ "success": true, "message": "...", "data": [], "pagination": { "page": 1, "limit": 10, "total": 0, "totalPages": 0 } }
{ "success": false, "message": "Validation failed", "errors": [{ "field": "title", "message": "Required" }], "requestId": "..." }
```
Status codes: 200, 201, 400, 401, 403, 404, 409, 413, 422, 429, 500. Unexpected errors always return a generic 500 message; details go to the server log only.

## Security controls in place (Phase 1)
- Helmet headers, `x-powered-by` disabled
- Strict CORS allowlist (`FRONTEND_URL`), credentials enabled for the future refresh cookie
- JSON body limit 100 kB; malformed or oversized bodies rejected with clean errors
- NoSQL-injection guard: bodies with `$operator`, dotted, or `__proto__` keys are rejected; Mongoose `sanitizeFilter` and `strictQuery` are on; Express uses the "simple" query parser
- Content engine: public reads see only published items, ownership checks for editors, atomic status changes, plain-text-only fields, image URLs restricted to your Cloudinary account
- Uploads: file type checked from the bytes, size limits, random storage names, per-user rate limit, one owner per file, files deleted with their content
- Donations: verified only when the payment gateway confirms to the server, amounts checked against our own record, one database transaction for status + totals + audit, records immutable, anonymous public history
- Payment details: hidden until verified by a second administrator; any edit withdraws verification; audited with masked values
- Global per-IP rate limit (health endpoint excluded); in-memory store, use Redis when running several instances
- Request IDs on every response and error; logs redact credentials and personal fields and never include query strings
- Firebase-verified identity, database-held roles checked on every request, permission-based route guards, fresh-login requirement for sensitive actions, SMS two-step for privileged roles, audit log
- Fail-fast environment validation; graceful shutdown; `/api/v1/health` returns 503 when the database is down
- These are controls, not a guarantee. Phase 8 verifies them with security tests and a dependency audit (`npm run audit:deps`).

## Endpoints so far
- Health: `GET /api/v1/health`
- Auth and administrators: `/auth/*`, `/users/*`, `/audit-logs` ([docs/AUTH.md](docs/AUTH.md))
- Content, each with public read, admin read (`/manage`), create, update, delete and publishing workflow: `/news`, `/events`, `/activities`, `/projects`, `/notices`, `/organization-members`, `/history` ([docs/CONTENT.md](docs/CONTENT.md))
- Public helpers for the frontend: `POST /contact`, `GET /donation-methods`
- Admin: `/contact-messages`, `/payment-channels`
- Media: `/media/*` (uploads), `/gallery` (photos), `/videos` ([docs/MEDIA.md](docs/MEDIA.md))
- Dashboard: `/dashboard/*` (administrators, per-role sections) and public `GET /impact` ([docs/DASHBOARD.md](docs/DASHBOARD.md))
- Donations: `/donations/*` (checkout, gateway callbacks, reports, export), `/donation-campaigns` ([docs/DONATIONS.md](docs/DONATIONS.md))

## Testing
```bash
npm test
```
Integration tests start an in-memory MongoDB (`mongodb-memory-server` downloads a MongoDB binary on the first run, so it needs internet once) and replace Firebase with a mock. They cover sign-in and permissions (Phase 2), plus the content workflow, ownership checks, public visibility, validation (HTML, operators, image hosts), private member details, event timeframes, notice expiry, the contact form and the payment-channel verification rules (Phase 3).

## Health check
`GET /api/v1/health` → 200 `{ status: "ok", database: "up", ... }` or 503 when degraded. It exposes no versions, hostnames or connection details.

## Phases
1. Architecture and setup ✅  2. Authentication and RBAC ✅  3. Core content APIs ✅  4. Media (Cloudinary) ✅  5. Donations ✅  6. Dashboard ✅  7. Frontend integration ✅  8. Testing and security audit ✅  9. Production deployment ✅


## Security checks
- `npm run security:scan`: static scan (no database needed). Fails if a data-changing route is public by accident, a protected route names no permission, a sensitive action skips the recent-sign-in rule, or unsafe code patterns appear.
- `npm run security:routes`: regenerates [docs/ROUTES.md](docs/ROUTES.md), the inventory of every endpoint and its protection. `npm test` then calls every documented route to confirm the real behaviour matches.
- `npm audit --omit=dev --audit-level=high`: known vulnerabilities in production dependencies.
- Maintenance jobs: `npm run donations:expire`, `npm run media:cleanup`, `npm run contacts:purge -- --days 365`. Details: [docs/SECURITY.md](docs/SECURITY.md), [docs/DATA_RETENTION.md](docs/DATA_RETENTION.md).

## Deploying
`render.yaml` (API and scheduled jobs), `.github/workflows/ci.yml` (checks on every change), `.github/dependabot.yml` (dependency updates) and `scripts/backup-db.sh` / `restore-db.sh` are included. Build and start: `npm run build` then `npm start` (the app compiles to `dist/src`, the maintenance jobs to `dist/scripts`). Full instructions: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).
# IqraWelfareFoundationBackend
