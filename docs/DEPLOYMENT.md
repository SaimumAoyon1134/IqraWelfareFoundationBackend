# Deploying the foundation's website and API

This is the whole launch, in order. Nothing here needs programming: it is accounts, settings and checks. Allow a day, spread over a few sittings, plus time for SSLCommerz's approval.

## 1. What runs where
| Part | Service | Why |
|---|---|---|
| Website (React) | **Cloudflare Pages** | Free static hosting, fast worldwide, free HTTPS, reads the `_headers` and `_redirects` files in the project |
| API (Node) | **Render**, web service, **Singapore** region, "Starter" (always-on) plan | Closest region to Bangladesh. It must be always-on: the payment provider sends its confirmations to this API, and a server that sleeps can miss or delay them |
| Scheduled jobs | Render cron jobs (in `render.yaml`) | Close unpaid checkouts, delete unused uploads, remove old handled messages |
| Database | **MongoDB Atlas** | Must be a *replica set* (Atlas always is): donations use transactions |
| Pictures, PDFs, videos | **Cloudinary** | Already built in |
| Administrator sign-in | **Firebase** (Google sign-in) | Already built in |
| Payments | **SSLCommerz** | Already built in |
| Domain name and DNS | Your registrar + **Cloudflare DNS** | One place for DNS, free |

Rough running cost: the domain (about USD 10 to 15 a year), the Render API plus its cron jobs (roughly USD 10 or more a month), and a paid Atlas plan if you want automated backups (see section 5). Everything else is free at the foundation's expected size. **Prices and plan features change: check each provider's current pricing page before you commit.**

You can use other hosts (Railway, Fly.io, Netlify, Vercel...): the API needs Node 22, a start command (`npm start`), a health check at `/api/v1/health`, and the settings in section 8. The `render.yaml` and `_headers` files are the only host-specific parts.

## 2. What to have ready
- A **domain name** (for example `iqrawelfare.org`). Decide the addresses now: the website at `https://iqrawelfare.org` and the API at `https://api.iqrawelfare.org`. **Pick one website address** (with or without `www`) and make the other redirect to it: the API accepts calls from exactly one website address.
- A **GitHub** account with the two projects pushed as two repositories (`iqra-welfare-api`, `iqra-welfare-site`). Commit `package-lock.json` in both: the builds need it. **Never commit a `.env` file.**
- Accounts: Cloudflare, Render, MongoDB Atlas, Firebase (Google account), Cloudinary, SSLCommerz merchant account.
- The Google account `welfarefoundationiqra@gmail.com` with 2-Step Verification on (see AUTH.md).

## 3. Step by step

### Step 1: Domain and DNS
Add the domain to Cloudflare (it walks you through changing the name servers at your registrar). Leave the records for later steps.

### Step 2: Database (MongoDB Atlas)
1. Create a project and a cluster in a region near Singapore. Choose a plan that has **automated backups** (section 5).
2. **Database Access:** create one database user for the API with a long random password, with *read and write on the `iqra` database only* (not "Atlas admin"). Keep the password in a password manager.
3. **Network Access:** allow only the API's addresses if your plan and Render's outbound addresses allow it (check Render's documentation for the current ranges). If you must allow all addresses (`0.0.0.0/0`), the long random password, TLS and the limited user are what protect you, so do not weaken them.
4. Copy the connection string and **put the database name in it**: `mongodb+srv://USER:PASSWORD@cluster.../iqra?retryWrites=true&w=majority`. This is the `MONGODB_URI`.
5. Optional hardening, once the API has run once: replace the user's role with a custom role that allows only *insert and find* on the `auditlogs` collection (and read and write on the others), so the audit trail stays append-only even if the API were taken over.

### Step 3: Sign-in (Firebase)
1. Create a Firebase project. **Authentication > Sign-in method:** enable **Google**; make sure **Email/Password and Phone are disabled**.
2. **Authentication > Settings > Authorized domains:** add the website's domain (for example `iqrawelfare.org`).
3. **Project settings > General:** register a *Web app* and note the four values (`apiKey`, `authDomain`, `projectId`, `appId`): they go into the website's build settings (section 9).
4. **Project settings > Service accounts > Generate new private key.** This downloads a JSON file: its `project_id`, `client_email` and `private_key` go into the API's settings. **Treat the file like a password**: put the three values into Render, then delete the file from your computer and from your Downloads folder.

### Step 4: Pictures and videos (Cloudinary)
Create an account and follow the hardening list in MEDIA.md (strict transformations, an upload preset limiting formats and size, a usage alert). You need the cloud name, API key and API secret.

### Step 5: Payments (SSLCommerz)
Test everything with **sandbox** credentials first (`SSLCOMMERZ_MODE=sandbox`): one paid and one cancelled payment, following the "Go-live checklist" in DONATIONS.md. Switch to live only at step 12. If the merchant panel asks for an IPN address, use `https://api.YOURDOMAIN/api/v1/donations/gateway/ipn`.

### Step 6: The API on Render
1. In Render: **New > Environment Group**, name it exactly `iqra-api`, and add the variables from section 8 (secrets included).
2. **New > Blueprint**, choose the API repository. Render reads `render.yaml` and creates the web service and the three scheduled jobs. Check the plan shown for each is the one you want.
3. When the first deploy finishes, open the service's address (`https://iqra-welfare-api.onrender.com/api/v1/health`): it should answer `{"success":true,...}`.
4. **Settings > Custom Domains:** add `api.YOURDOMAIN`, and create the DNS record Render shows (in Cloudflare set it to **DNS only**, grey cloud, so Render can manage its own HTTPS).
5. In the service's settings choose **auto-deploy after CI checks pass**.
6. Update `API_PUBLIC_URL` to `https://api.YOURDOMAIN` and redeploy.

### Step 7: Create the administrator (once)
On your own computer, in the API project:
1. Create a file named `.env.production.local` (it is ignored by git: never commit it) containing at least `MONGODB_URI`, the three `FIREBASE_*` values and `ADMIN_ALLOWED_EMAILS` from step 8. If anything else is required the program says which setting, never its value.
2. Run:
   `npm ci && npm run build`
   `node --env-file=.env.production.local dist/scripts/create-super-admin.js --email welfarefoundationiqra@gmail.com --name "Iqra Welfare Foundation"`
3. **Delete the file afterwards.** It holds secrets.
This creates the account in the production database and in Firebase. It refuses to run if an administrator already exists.

### Step 8: The settings the API reads (environment group `iqra-api`)
| Name | Value | Secret |
|---|---|---|
| `MONGODB_URI` | The Atlas connection string with `/iqra` | **yes** |
| `FIREBASE_PROJECT_ID` | From the service-account file | |
| `FIREBASE_CLIENT_EMAIL` | From the service-account file | |
| `FIREBASE_PRIVATE_KEY` | From the service-account file, exactly as written (with its `\n` sequences) | **yes** |
| `FRONTEND_URL` | `https://iqrawelfare.org` (the one website address, https, no path or trailing slash) | |
| `API_PUBLIC_URL` | `https://api.iqrawelfare.org` | |
| `ADMIN_ALLOWED_EMAILS` | `welfarefoundationiqra@gmail.com` | |
| `ADMIN_GOOGLE_ONLY` | `true` | |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` | From Cloudinary | |
| `CLOUDINARY_API_SECRET` | From Cloudinary | **yes** |
| `SSLCOMMERZ_STORE_ID` | From SSLCommerz | |
| `SSLCOMMERZ_STORE_PASSWORD` | From SSLCommerz | **yes** |
| `SSLCOMMERZ_MODE` | `sandbox` until step 12, then `live` | |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_FROM`, `CONTACT_NOTIFY_EMAIL` | Optional: to be emailed when someone uses the contact form | |
| `SMTP_PASS` | Optional | **yes** |
| `LOG_LEVEL` | `info` | |

The blueprint itself sets `NODE_ENV=production`, `TRUST_PROXY=1` and the Node version. Leave `ENFORCE_MFA`, `RATE_LIMIT_*` and `PORT` unset (Render provides the port). **If the API refuses to start, the log names the setting that is wrong and never prints its value.**

### Step 9: The website on Cloudflare Pages
1. **Workers & Pages > Create > Pages > Connect to Git**, choose the website repository.
2. Build command `npm run build`, output directory `dist`.
3. **Variables (Production)**: `NODE_VERSION` = `22`, `VITE_API_BASE_URL` = `https://api.YOURDOMAIN` (just the address, no `/api`), `VITE_SITE_URL` = `https://YOURDOMAIN`, and the four `VITE_FIREBASE_*` values from step 3. These are baked into the site when it is built, so **rebuild after changing any of them**.
4. **Custom domains:** add `YOURDOMAIN` (and `www`, with a redirect to the one you chose).
5. Open `public/_headers` and replace `https://api.example.org` with your API address. It starts in *report-only* mode: it blocks nothing. After the site works, browse every page, the donation flow and the admin sign-in with the browser console open; when no "Content Security Policy" reports appear, rename `Content-Security-Policy-Report-Only` to `Content-Security-Policy` to enforce it.

### Step 10: Check it end to end
- `https://api.YOURDOMAIN/api/v1/health` answers success.
- The website loads with real data (activities, news, gallery). The browser console shows no red errors.
- Switch the site to Bangla and back; open a news item, the donation page, the contact form (send a test message).
- `/admin/login`: **Continue with Google** with `welfarefoundationiqra@gmail.com` reaches the dashboard. A different Google account is refused.
- Create a draft news item with a picture, preview it, publish it, and see it on the public site; unpublish it.
- Upload one photo and one short video (a real video: this is the one thing I could not test against Cloudinary).
- **Sandbox donation:** pay, return to the result page, see "confirmed"; the campaign total rises. Cancel one: the page says it was not completed. The dashboard's totals and "reconciliation" agree.
- Run the CI pipelines once (push to `main`) and confirm they pass.

### Step 11: Safeguards before real money
Work through the "Before launch" list in SECURITY.md, then OPERATIONS.md section 3: **take a backup and restore it into a test database once**. A backup that has never been restored is a hope, not a backup.

### Step 12: Go live
Switch `SSLCOMMERZ_MODE` to `live` with the live store credentials, redeploy, and make one small real donation. Check it in SSLCommerz's panel and in the dashboard. Then announce the site.

## 4. Releasing a change later
Push to `main` (or merge a pull request). CI runs the checks; Render and Cloudflare Pages then deploy. If a release misbehaves:
- **API:** Render > the service > **Deploys** > pick the last good deploy > **Rollback**.
- **Website:** Cloudflare Pages > **Deployments** > the last good one > **Rollback to this deployment**.
Database changes in this project are additive; there is no migration step.

## 5. Backups (read this)
Donation records are the foundation's financial record. Before launch:
- Choose an Atlas plan with **automated backups** (compare the plans on Atlas's pricing page: free tiers differ in this). Do not run live donations on a database that has no backup.
- Whatever the plan, also keep your own encrypted copies: see OPERATIONS.md.
- Practice a restore (OPERATIONS.md) before launch and then twice a year.

## 6. If something does not work
| Symptom | Most likely cause |
|---|---|
| The API does not start; the log names a setting | That setting is missing or malformed in the `iqra-api` group |
| The website loads but shows sample data | `VITE_API_BASE_URL` was missing at build time: set it and rebuild |
| Browser shows a CORS error | `FRONTEND_URL` is not *exactly* the website's address (https, same `www` or not, no trailing slash) |
| "Access denied" for the administrator | `ADMIN_ALLOWED_EMAILS` does not match the Google account, or step 7 was not run against the production database |
| Google sign-in window says the domain is not authorised | Add the website's domain under Firebase > Authentication > Authorized domains |
| Sign-in popup works locally but not live | `VITE_FIREBASE_*` values missing in Cloudflare, or the site was not rebuilt after adding them |
| Donor returns from payment and sees "not found" or stays pending | `API_PUBLIC_URL` or `FRONTEND_URL` wrong; or the payment provider cannot reach the API: check the SSLCommerz panel and the API log |
| Everybody gets "Too many requests" | `TRUST_PROXY` is not `1` (the API logs an error at start-up if so) |
| Uploads fail with 503 | Cloudinary settings missing or wrong |
| A video upload fails in the browser | The Content-Security-Policy is enforced without `https://api.cloudinary.com` in `connect-src` |
