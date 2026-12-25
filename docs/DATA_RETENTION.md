# Data retention

What the system keeps, why, for how long, and how it is removed. The periods below are **recommendations for the foundation to confirm**, not legal advice: Bangladesh has record-keeping rules for non-profit organizations and for financial records, and a data-protection law may apply. Please have the foundation's accountant or lawyer confirm them.

| Data | Contains | Kept | Removal |
|---|---|---|---|
| **Donations** | donor name, email, phone, amount, payment references | Financial records: keep for the period your auditors and the law require (commonly 6 to 10 years) | Not deletable through the API or the database layer (immutable). If a donor asks for removal after the retention period, a database administrator anonymises the name, email and phone fields and keeps the amounts |
| **Audit log** | who did what and when (administrator emails, IP addresses, never passwords or payment details) | Same period as the donations it protects | Append-only. Do not delete. For long-term storage use the database provider's archive feature |
| **Contact messages** | sender name, email, phone, message | Until handled, then 1 year | `npm run contacts:purge -- --days 365` removes HANDLED and SPAM messages older than that. NEW and READ messages are never removed automatically. Run `--dry-run` first |
| **Unpaid checkouts** | the same donor details, with status PENDING or FAILED | Marked FAILED after 24 hours by `npm run donations:expire`. They stay as records of attempted payments | Included in the donation retention rule above |
| **Administrator accounts** | name, email, role, last sign-in | While the person is an administrator | Deactivate (`PATCH /users/:id/deactivate`); the record stays so that the audit log still names the person. Delete the Firebase account too if they leave for good |
| **Uploaded media** | photos, PDFs, videos | While the content using them is published | Deleted with the content. Unused uploads are removed by `npm run media:cleanup` |
| **Server logs** | request path, status, request id; never bodies, tokens or cookies (redacted) | Whatever the hosting provider keeps (typically 7 to 30 days) | Provider setting |

## Scheduled jobs (run daily)
- `npm run donations:expire`
- `npm run media:cleanup`
- `npm run contacts:purge -- --days 365` (weekly is enough)

## Requests from people
- **"What do you hold about me?"** Search donations by email (`GET /donations?search=...`, finance roles) and contact messages (`GET /contact-messages`), and answer from those.
- **"Delete my message."** A super administrator or admin can delete a contact message (`DELETE /contact-messages/:id`, audited).
- **"Delete my donation record."** Donation amounts must stay for the foundation's accounts. Explain that, and anonymise the personal fields when the retention period allows.
