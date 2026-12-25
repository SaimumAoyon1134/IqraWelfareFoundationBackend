# Dashboard APIs (Phase 6)

Administrators only (`dashboard:read`), plus the permission for the data each endpoint shows. Responses are never cached. Money figures come **only from VERIFIED donations**.

## Who sees what
Every endpoint checks the caller's permissions on the server. The overview simply leaves out sections the caller may not read (the response lists the included ones in `sections`).

| Role | Content counts | Donations | Recent admin activity and administrator count |
|---|---|---|---|
| SUPER_ADMIN | all | yes | yes |
| ADMIN | all | no | no |
| EDITOR | all | no | no |
| VIEWER | all | no | no |
| FINANCE_ADMIN | projects only | yes | no |

## Endpoints
| Path | Needs | Returns |
|---|---|---|
| `GET /dashboard/overview` | dashboard:read | `content` (per resource you may read: `published`, `pendingReview`, `draft`, `archived`, `total`; events add `upcoming`; projects add `ongoing`), `donations` (finance only), `administrators` (`total`, `active`, `inactive`, `byRole`: roles that manage users only), `recentActivity` (last 10 audit entries, SUPER_ADMIN only), `sections`, `generatedAt` |
| `GET /dashboard/recent-news?limit=5` | news:read | Most recently changed news with status (drafts included). `limit` 1 to 20 |
| `GET /dashboard/recent-events?limit=5` | events:read | Same for events, with start and end dates |
| `GET /dashboard/recent-notices?limit=5` | notices:read | Most recently changed notices with status, pinned flag and dates (drafts included) |
| `GET /dashboard/pending-approvals?limit=10` | dashboard:read | Everything waiting for review that the caller may read, newest first, with `total`, per-type `counts`, and for each item `canApprove` (whether this role may publish it) and who submitted it |
| `GET /dashboard/donations-summary` | donations:read | Verified total, average, last 30 days against the 30 days before and the percent trend, pending (with how many are older than 24 hours), failed in 30 days, a 30-day daily timeline (zero-filled, Bangladesh time), top 5 campaigns, and whether stored totals match the donation records |
| `GET /dashboard/projects-summary` | projects:read | Published projects by status, target and collected totals, beneficiaries, unpublished count, the ongoing ones with progress and funding percent |
| `GET /dashboard/activities-summary` | activities:read | Counts by status, published by category, featured count, beneficiaries total, 5 most recent |
| `GET /impact` | public | Home-page counters (below). Cached 5 minutes |

Donation summaries contain no donor names, emails or phone numbers.

## Public impact counters (`GET /impact`)
Built only from **published** records, so nothing is made up:
- **peopleHelped:** sum of `beneficiaries` on published activities. Staff enter these figures after confirming them. People who took part in several activities are counted in each, so describe it as "people reached", not "unique people".
- **projects:** published projects.
- **campaigns:** published campaigns that reached their goal ("successful").
- **volunteers:** not reported. The system holds no volunteer data. The frontend should hide that tile, or you can add a source later (for example a volunteer register).
- `totals`: verified amount raised and number of donations.

With no data the counters are zero, not sample numbers. The response has `verified: true` because every figure comes from real, published records; the frontend's "placeholder" notice can switch off.

## Reading the numbers correctly
- "Pending review" is content waiting for a publisher: this is the editors' and admins' to-do list.
- Donation trend compares verified money in the last 30 days with the 30 days before; it is `null` when there is nothing to compare.
- `reconciliation.ok = false` means a campaign's or project's stored total differs from the sum of its verified donations. Treat it as an alert and open `GET /donations/reports` for the details.
- A growing `pending.olderThan24h` means payments are being started but not confirmed: check the gateway notification setup, or re-verify the donations.
