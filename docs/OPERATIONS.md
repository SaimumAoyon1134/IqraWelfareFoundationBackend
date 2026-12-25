# Running the site

What to check, how to back up and recover, and what to do when something goes wrong. Launch steps are in DEPLOYMENT.md; security rules are in SECURITY.md.

## 1. Routine
**Every day (two minutes), on the dashboard:**
- "Unpaid for over 24 hours" should be small. A growing number means payments are started but not confirmed: check the payment provider's panel and the API log (see section 8).
- The donations card must not show the warning *"totals do not match the confirmed donation records"*. If it does, stop publishing figures and follow SECURITY.md, "Payments look wrong".
- "Recent activity" shows nothing you do not recognise (refused sign-ins, "tried something their role does not allow").

**Every week:** reconcile the week's confirmed donations with the SSLCommerz merchant panel (counts and totals should agree). Look at the monitoring alerts you received.

**Every month:** merge or dismiss Dependabot pull requests (section 6); review who has access to each service (section 7); check usage against the free limits of Cloudinary and Firebase.

**Twice a year:** restore a backup into a test database (section 3) and rotate secrets (section 4).

## 2. Monitoring (set up before launch)
Use any uptime service (UptimeRobot, Better Stack and similar have free plans), alerting an email address that is read daily:
1. `https://api.YOURDOMAIN/api/v1/health`: every 5 minutes. It answers an error (503) when the database is unreachable, so one check covers the API and the database.
2. `https://YOURDOMAIN`: every 5 minutes.
3. Optional: a "keyword" check on the health address for the text `"success":true`.

Also switch on the providers' own alerts: **Render** (failed deploys, crashes), **MongoDB Atlas** (connections, storage, and backup failures), **Cloudinary** (usage), and **Firebase** (budget alerts if billing is enabled).

## 3. Backups and restore
**What to protect:** the database (everything: donations, content, audit log). Pictures and videos live at Cloudinary; the code lives in GitHub.

1. **The provider's backups.** Use an Atlas plan that has automated backups, and find where to restore from in the Atlas console *before* you need it.
2. **Your own copies**, at least weekly and before and after a large campaign:
   `MONGODB_URI="..." BACKUP_GPG_RECIPIENT="you@example.org" scripts/backup-db.sh`
   This needs the MongoDB Database Tools. With the GPG variable set the file is encrypted. **A backup holds donor names, emails and phone numbers**: keep it encrypted, store one copy away from the computer that made it, and never email it or put it in a shared folder. Delete copies older than your retention period (DATA_RETENTION.md).
3. **A restore drill** (do it before launch, then twice a year). Restore into a *new* database name so nothing live is touched:
   `scripts/restore-db.sh backups/FILE.archive.gz "mongodb+srv://.../?retryWrites=true&w=majority" iqra iqra_restore_test`
   (Encrypted files first: `gpg --output backup.archive.gz --decrypt FILE.archive.gz.gpg`.) Then point a local copy of the API at `.../iqra_restore_test` and check that donations, the audit log and the content are there. Delete the test database afterwards.
4. **A real recovery:** stop the API (Render > Suspend), restore, then resume. Restoring over the live name asks you to type `RESTORE` first. Afterwards open the dashboard and check the reconciliation card.

## 4. Rotating secrets
Rotate on this schedule, and **immediately** if a secret may have been seen by someone it should not have, or when a person with access leaves.
| Secret | How |
|---|---|
| Firebase service account key | Firebase > Project settings > Service accounts > generate a new key; update the three `FIREBASE_*` values in the Render group; redeploy; then delete the *old* key in Google Cloud > IAM > Service accounts > Keys |
| MongoDB database password | Atlas > Database Access > edit the user > new password; update `MONGODB_URI` in Render; redeploy |
| Cloudinary API secret | Cloudinary > Settings > API Keys > generate a new key; update the Render group; redeploy; remove the old key |
| SSLCommerz store password | In their merchant panel; update the Render group; redeploy |
| The Google account password and recovery details | Google account security page; keep the printed backup codes current |

After rotating, make one test donation in sandbox mode or check the health address, to be sure the API still connects to everything.

## 5. Scheduled jobs
They run by themselves (Render cron jobs): daily the unpaid-checkout closer and the unused-upload cleaner, weekly the old-message purge. In Render, each job's page shows its last run and any error. If a job has been failing for days, the effects are small (old unpaid checkouts stay listed as pending; unused uploads stay in Cloudinary) but fix it.

## 6. Keeping software up to date
- **Dependabot** opens a pull request weekly for updates and immediately for security fixes. Read the summary, wait for the CI checks to go green, merge. For a major version jump (for example a new Express version), merge only after testing on the sandbox.
- **CI** (`.github/workflows/ci.yml`) runs on every change: types, the security scanner, the tests, the build, and the vulnerability audit. Do not merge a red build.
- **Node:** the project targets Node 22. When Node 22 nears its end of life, update `.node-version` and the Render and Cloudflare `NODE_VERSION` settings together, run the tests, and release.
- Keep SSLCommerz's sandbox account: test any change to the donation flow there first.

## 7. Who has access
Every person uses their **own** account with 2-Step Verification on; nobody shares a login. Review this list monthly:
GitHub (both repositories) · Render · Cloudflare (DNS and Pages) · MongoDB Atlas · Firebase/Google Cloud · Cloudinary · SSLCommerz · the domain registrar · the foundation's Google account (the administrator login).

When someone leaves: remove them from each service above the same day, rotate the secrets they could see (section 4), and if they knew the Google account's password, change it and replace the backup codes.

## 8. When something goes wrong
**First look at:** the health address; Render > the service > **Logs** (the log shows the request id of each failure, never passwords, tokens or donors' contact details); the dashboard.

| Situation | What to do |
|---|---|
| The API is down | Render > Events and Logs. A bad deploy: **Rollback** to the last good one. A missing or wrong setting: the log names it. Database unreachable: check Atlas status and the connection string |
| The website is down or wrong | Cloudflare Pages > Deployments > roll back. Check DNS if the whole domain fails |
| A release broke something | Roll back first (DEPLOYMENT.md section 4), investigate after |
| The payment provider is unavailable | Donors see a "payment service unavailable" message and nothing is counted. Nothing to repair. If confirmations were delayed, use **Verify** on those donations later: the provider's answer decides |
| Donations stuck as pending | Normal for a minute or two. Longer: check the provider's panel, then re-verify each donation (the API's `PATCH /donations/:id/verify`). Never edit records by hand |
| The database is damaged or lost | Atlas restore, or your own backup (section 3). Then check the reconciliation card |
| The administrator's Google account may be compromised | From another device, sign out everywhere in Google's security page and change the password; in the site's admin, "Sign out" (ends all sessions); review recent activity; rotate the Firebase key (section 4) |
| A secret leaked | Rotate it (section 4) at once, then look for unusual activity at that provider |
| The administrator cannot sign in at all | Recovery path in AUTH.md ("If access is lost") |
| Someone is attacking the site | Cloudflare > Security can block addresses or countries and add challenges for the website. For the API: lower the rate limits, or block the address at Render. To stop payments instantly, remove the SSLCommerz settings: checkout answers 503 and nothing else is affected |

Keep a short written note of each incident: what happened, when, what you did.

## 9. Limits of this setup
- **Run one API instance.** The rate limiter counts per server: a second instance would double every limit. Scaling beyond one needs a shared Redis store first.
- **Free tiers** (Cloudinary, Firebase, Atlas free) have quotas and fewer protections: watch the usage and upgrade before a big campaign, not during it.
- **No alerting on donation anomalies** beyond the dashboard. The weekly reconciliation against the provider's panel is the control.
