# Donations (Phase 5)

**Rule: a donation is VERIFIED only when the payment gateway (SSLCommerz) confirms the payment to this server.**
Nothing a donor's browser sends, and nothing an administrator types, can mark a donation as paid. Amounts are **whole taka (BDT)**.

## The payment flow
```
Frontend --POST /donations/checkout--> API   creates a PENDING donation, asks SSLCommerz for a payment session
Frontend <------- { transactionId, redirectUrl } --------
Donor's browser ---> SSLCommerz page (bKash, Nagad, cards, banking). The donor pays there.
SSLCommerz ---> browser redirect to POST /donations/gateway/success|fail|cancel
SSLCommerz ---> server notification (IPN) to POST /donations/gateway/ipn
API: reads ONLY tran_id and val_id from the request, then ASKS SSLCommerz itself (validation API)
     and checks the answer against its own record (transaction id, amount, currency, one-time validation id).
API: if all agree, ONE database transaction: donation -> VERIFIED, campaign total +, project total +, audit entry.
Browser lands on  FRONTEND_URL/donations/result?ref=IQ...&status=...   (the frontend then calls GET /donations/status/:ref)
```

## What protects the money
| Threat | Control |
|---|---|
| Forged "payment succeeded" request | Requests are never believed. The API asks the gateway directly; an unconfirmed call changes nothing |
| Forged "failed/cancelled" request to cancel a real payment | Also checked with the gateway. A donation that is already VERIFIED can never be downgraded |
| Paying less than the donation says | The gateway's amount must equal our stored whole-taka amount, currency BDT, and the transaction id must match. Any mismatch: nothing is counted, the donation is marked failed (GATEWAY_MISMATCH) and an audit entry and an error log are written |
| Reusing one payment for several donations | The gateway validation id is unique in the database |
| Counting a payment twice (redirect + notification + retries) | The status change is a conditional, atomic update; totals change only in the one request that wins it |
| Totals out of step with records | Status, totals and the audit row change in a single MongoDB transaction. The report endpoint compares stored totals with the sum of verified donations and lists any drift |
| Changing or deleting a recorded donation | Amount, donor, campaign, project and references are immutable, and no donation can be deleted, at the model level. No API edits them |
| Admin marking a donation paid | There is no such endpoint. `PATCH /donations/:id/verify` only re-asks the gateway |
| Double submit of the checkout | `Idempotency-Key` header: same key and request returns the same payment page; a different request with the same key is refused |
| Abuse of checkout | 10 per hour per IP, strict validation (whole taka, 10 to 10,000,000), campaign and project must be published and open |
| Donor privacy | Public endpoints return no names, emails, phones or references of others. Public history is opt-in per donor and shows amount and date only |
| Spreadsheet attacks | CSV export neutralises cells that start with `=`, `+`, `-`, `@` |

## Endpoints
| Who | Method and path | Notes |
|---|---|---|
| Public | `POST /donations/checkout` | Body: `amount`, `donorName`, `donorEmail`, `donorPhone`, optional `campaignId`, `projectId`, `showInPublicHistory`. Header `Idempotency-Key` (16 to 64 chars) recommended. Returns `{ transactionId, redirectUrl }` |
| Public | `GET /donations/status/:transactionId` | `{ status, amount, currency, campaign, date }`. No personal data |
| Public | `GET /donations/history` | Anonymous, consenting, verified donations only |
| Public | `GET /donations/stats` | `{ totalRaised, donationCount }` from verified donations |
| Public | `GET /donation-campaigns`, `GET /donation-campaigns/:id` | Published campaigns: `goal`, `raised`, `fundingPercent`, `isOpen`, `image` (matches the frontend's campaign) |
| Gateway | `POST /donations/gateway/success`, `/fail`, `/cancel`, `/ipn` | Called by SSLCommerz and the donor's browser. Exempt from the browser-origin check, harmless to forge |
| donations:read | `GET /donations`, `GET /donations/:id` | Full records with donor details. Filters, search, pagination |
| donations:read | `GET /donations/reports?from&to&groupBy=day\|month` | Totals by status, period, campaign, plus reconciliation drift |
| donations:verify | `PATCH /donations/:id/verify` | Re-checks with the gateway. Needs a recent sign-in |
| donations:export | `GET /donations/export?from&to` | CSV of verified donations. Needs a recent sign-in, is audited |
| campaigns:* | `/donation-campaigns/manage`, create, update, delete, publish... | Same workflow as other content. A campaign with donations cannot be deleted (archive it) |

Donation statuses: PENDING, VERIFIED, FAILED, REFUNDED. Failure reasons: FAILED, CANCELLED, EXPIRED, GATEWAY_UNAVAILABLE, GATEWAY_MISMATCH.
FINANCE_ADMIN and SUPER_ADMIN only; both require SMS two-step verification in production.

## Frontend integration (Phase 7)
1. Replace the manual "send money to this number" section with a "Donate securely" button.
2. On click: generate a UUID (the `Idempotency-Key`), `POST /donations/checkout`, then `window.location = data.redirectUrl`.
3. Build the page `/donations/result?ref=IQ...`: call `GET /donations/status/:ref` and show verified / failed / still processing. The `status` query parameter is only a hint.
4. Campaign cards already match: `goal`, `raised`, `image`.

## Running it
- **Replica set required.** Transactions need MongoDB as a replica set. MongoDB Atlas always is one. For local MongoDB start it with `mongod --replSet rs0` and run `rs.initiate()` once. The tests start their own in-memory replica set.
- **Scheduled jobs (daily):** `npm run donations:expire` (marks unpaid checkouts older than 24 hours as FAILED/EXPIRED; a late confirmation can still verify them) and `npm run media:cleanup`.
- **Re-verify:** if a notification was missed, a finance admin uses `PATCH /donations/:id/verify`.

## Go-live checklist (SSLCommerz)
1. Open an SSLCommerz merchant account; use **sandbox** credentials first (`SSLCOMMERZ_MODE=sandbox`).
2. Set `API_PUBLIC_URL` to this API's public https address, and `FRONTEND_URL` to the website.
3. In the SSLCommerz merchant panel, set the **IPN URL** to `<API_PUBLIC_URL>/api/v1/donations/gateway/ipn` if the panel asks for one (the API also sends it with every session).
4. **Verify the integration in the sandbox.** The field and endpoint names in `src/services/sslcommerz.service.ts` follow SSLCommerz's public documentation as I know it, and I could not test them against the real service. Make one sandbox payment and one cancelled payment and confirm: the session returns a `GatewayPageURL`, the validation answer has `status` VALID/VALIDATED, `tran_id`, `val_id`, `amount`, `currency_type`, `bank_tran_id`, `card_type`, and the status query returns the same. If any name differs, change it in that one file.
5. Check that the amount the gateway reports equals the donor's amount (not an amount after fees). The API compares it exactly with what the donor chose.
6. Switch to `live` credentials and `SSLCOMMERZ_MODE=live` only after the sandbox run passes. Make a small real donation and check it appears in the reports.
7. Schedule the two daily jobs. Set a retention period for donor data.

## Not included, by decision
- **Refunds.** The REFUNDED status exists, but nothing sets it yet. Refunds are issued in the SSLCommerz panel; reflecting them safely needs the gateway's refund-status API (a later step).
- **Cash and direct bank transfers** are not recorded: only gateway-confirmed payments exist in this system. The manual payment-channel feature from Phase 3 can stay empty.
- **Gateway fees.** The recorded amount is what the donor paid; fees are not tracked.
