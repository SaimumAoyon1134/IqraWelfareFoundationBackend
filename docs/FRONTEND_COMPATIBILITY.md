# Frontend compatibility review (Phase 1)

Reviewed against the existing React frontend (`iqra-welfare-foundation`): `src/services/*`, `src/types/*`.

## What already fits
- **Envelope.** The frontend reads `response.data.data`. The backend envelope `{ success, message, data, pagination? }` is compatible.
- **Auth model (decided in Phase 2).** Administrators sign in with Firebase; the frontend sends the Firebase ID token as `Authorization: Bearer`. No cookies, so `withCredentials` and CSRF handling are not needed. The frontend gains a login page, an `AuthContext` and an Axios interceptor in Phase 7. Contract: `docs/AUTH.md`.
- **Verified money only.** The frontend shows `raised` / `goal` for campaigns; the backend will compute `raised` from VERIFIED donations.

## Differences (status after Phase 3)

| # | Frontend today | Backend spec | Plan |
|---|---|---|---|
| 1 ✅ | Every public text is bilingual: `Localized = { en, bn }` | Plain `title`, `content`, ... strings | **Done.** Stored as `{ en, bn? }`; public responses always return both (Bangla falls back to English). |
| 2 ◐ | `GET /gallery/photos`, `/gallery/videos` | `/gallery`, `/videos` | **Backend done** (Phase 4). Frontend services get repointed in Phase 7. |
| 3 ◐ | `GET /campaigns` | `/donation-campaigns` | **Backend done** (Phase 5): `goal`, `raised`, `image`, `slug`. Repoint in Phase 7. |
| 4 | `GET /members` | `/organization-members` | Repoint in Phase 7. |
| 5 ✅ | `GET /donation-methods` (bKash/Nagad/bank details shown to donors) | Not in spec | **Done.** `/payment-channels` (admin, two-person verification) and public `GET /donation-methods`. |
| 6 ✅ | `GET /history` (timeline), `GET /impact` (counters) | Not in spec | **Done.** `/impact` returns `{ verified, stats: [{ key, value }] }` computed from published records. It has no `volunteers` entry: there is no volunteer data, so the frontend must hide that tile (or you add a source for it). |
| 7 ✅ | `POST /contact` (contact form) | Not in spec | **Done.** Validated, rate-limited, honeypot, stored, emailed when SMTP is set. A 2xx means "stored". |
| 8 | Public lists are plain arrays, no paging | Pagination required | Public list endpoints return `data[]` + `pagination`; frontend passes `?limit=` and ignores `pagination` until it needs it. |
| 9 ✅ | Gallery items carry `width`/`height` (layout-shift prevention) | `imageUrl`, `publicId` | **Done.** Stored from the upload; public photos also return `srcSet` and `thumbnail`. |
| 10 | Frontend `Notice.attachment.url` | `attachmentUrl`, `attachmentPublicId` | Map in the response serializer (DTO layer), never leak `publicId`. |

## Mapping notes for Phase 7
- Public content responses already match the frontend types (`Activity`, `NewsItem`, `Notice`, `Member`, `DonationMethod`). Differences: `image` can be `null` (frontend should show its placeholder); dates are ISO strings; ids are Mongo ids.
- Events are a separate endpoint. The frontend's news page merges `/news` and `/events` (events already carry `category: "event"`, `eventDate`, `location`).
- Public lists are paginated (`limit` up to 100). The frontend passes `?limit=100` where it needs everything.

## Donations (Phase 5): the payment page changes
The frontend's donation page currently tells donors to send money to a bKash/Nagad/bank number. With the gateway flow it becomes a "Donate securely" button that calls `POST /donations/checkout` and redirects to the gateway, plus a result page that reads `GET /donations/status/:ref`. The manual payment-channel feature (`/donation-methods`) can stay empty. Details in `docs/DONATIONS.md`.
