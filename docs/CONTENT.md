# Content APIs (Phase 3)

News, events, activities, projects, notices, organization members and history milestones share one engine (`src/modules/content/`), so the security rules exist once and behave identically everywhere.

## Endpoints (same shape for every module)
| Who | Method and path | Notes |
|---|---|---|
| Anyone | `GET /<module>` | Published items only. Pagination, `search`, `sort` preset, module filters |
| Anyone | `GET /<module>/:key` | `:key` is the **slug** (news, events, activities, projects) or the **id** (notices, members, history). Drafts answer 404 |
| Signed in | `GET /<module>/manage`, `GET /<module>/manage/:id` | All statuses. Needs `<module>:read` |
| Signed in | `POST /<module>` | Creates a DRAFT. Needs `<module>:create` |
| Signed in | `PATCH /<module>/:id` | Needs `<module>:update` and the ownership rule below |
| Signed in | `DELETE /<module>/:id` | Needs `<module>:delete` |
| Signed in | `PATCH /<module>/:id/submit` | DRAFT to PENDING_REVIEW. Needs `:update`, own draft |
| Signed in | `PATCH /<module>/:id/publish` `/unpublish` `/archive` `/reject` | Need `<module>:publish` |

Modules and paths: `/news`, `/events`, `/activities`, `/projects`, `/notices`, `/organization-members`, `/history`.
Other public endpoints for the frontend: `POST /contact`, `GET /donation-methods`.
Admin only: `/contact-messages`, `/payment-channels`. See `docs/AUTH.md` for sign-in and the permission table.

## Publishing workflow
```
DRAFT --submit--> PENDING_REVIEW --publish--> PUBLISHED --unpublish--> DRAFT
        ^------------- reject ---------'            any state --archive--> ARCHIVED --publish--> PUBLISHED
```
- Invalid moves answer `409`. Moves are atomic, so two admins cannot both win a race.
- The **first** publication date is kept when content is unpublished and published again.
- Projects call this field `publishStatus`, because their `status` is the operational status (PLANNING, ONGOING, COMPLETED, SUSPENDED, CANCELLED). In admin lists use `?publishStatus=`; in public lists `?status=` filters by operational status.

## Who may edit what (ownership / IDOR protection)
- Anyone with `<module>:publish` (ADMIN, SUPER_ADMIN) can edit any item.
- Everyone else (EDITOR) can edit **only their own items, and only while DRAFT**. After submitting for review, or once published, an editor is locked out until a publisher returns it.
- Clients can never send `status`, `createdBy`, `publishedAt` and similar fields: bodies are strict, and unknown fields answer `422`.

## Languages
Public text is stored as `{ "en": "...", "bn": "..." }`. English is required, Bangla optional.
Public responses always contain both: a missing Bangla value falls back to the English text, matching the frontend's `Localized` type. Admin responses return what is stored.

## Plain text only
Every text field rejects HTML (`<tag>`, comments) and strips control characters, so stored content can never carry script into any page. Multi-line fields (article body, description) separate paragraphs with a blank line; public responses split them into `body: { en: string[], bn: string[] }` like the frontend expects.

## Images and files
References look like `{ "url": "https://res.cloudinary.com/<cloud>/...", "publicId": "...", "width": 1200, "height": 800 }` and must be on `res.cloudinary.com` over https, inside your cloud (`CLOUDINARY_CLOUD_NAME`), with the URL containing the publicId. Anything else answers `422`. Phase 4 adds the upload endpoints that produce these references and deletes assets when content is deleted.

## Query parameters
`page` (default 1), `limit` (default 20, max 100), `search` (matches titles and summaries, treated literally), `sort` (named presets such as `newest`, `oldest`, `title`; never raw field names). Unknown parameters answer `422`.
Module filters: news `category`; events `category`, `timeframe=upcoming|ongoing|completed`; activities `category`, `featured=true|false`; projects `category`, `status`; notices `category`; members `designation`.

## Module notes
| Module | Rules worth knowing |
|---|---|
| News | Categories NEWS / ANNOUNCEMENT. `author` defaults to the creator's name |
| Events | `endDate` defaults to `startDate`. `endDate >= startDate`, `registrationDeadline <= startDate` (re-checked on partial updates). The public shape mimics the frontend's news item with `category: "event"` |
| Activities | Categories are focus areas, not claims of past work. `beneficiaries` and `impactSummary` are for **verified** figures only; leave them empty until confirmed. `objectives` and `expectedImpact` are aims |
| Projects | `collectedAmount` is server-managed (Phase 5 computes it from verified donations) and rejected if a client sends it. `targetAmount` is whole BDT. `progress` is work completion (0 to 100); `fundingPercent` is derived |
| Notices | Publish date is `publishedAt`. Expired notices disappear from the public list. Pinned notices sort first. Optional PDF attachment |
| Members | **Real names only.** `email` and `phone` are private: never in public responses, and hidden from admin responses unless the caller has `members:read-private` (ADMIN, SUPER_ADMIN). Social links must be https links on the matching site |
| History | Optional free-text `year`. Leave empty until the date is confirmed |

## Contact messages
`POST /contact` (public): rate-limited (5 per hour per IP), validated, honeypot field `website` (filled = silently dropped). Stored as NEW; an email goes to `CONTACT_NOTIFY_EMAIL` when SMTP is configured, otherwise the message is only stored. The response never reveals stored data.
`/contact-messages` (ADMIN, SUPER_ADMIN): list, read, set status NEW / READ / HANDLED / SPAM, delete (for privacy requests). Messages hold personal data; decide how long to keep them.

## Payment channels (bKash, Nagad, bank)
`GET /donation-methods` (public) returns **verified channels only**, shaped like the frontend's `DonationMethod`, with `Cache-Control: no-store`.
Managed at `/payment-channels` by FINANCE_ADMIN and SUPER_ADMIN, each change needing a **recent sign-in**:
1. A channel starts unverified and hidden.
2. **Any edit removes verification** and hides it again.
3. **Two-person rule:** the person who last changed the details cannot verify them (`FOUR_EYES_REQUIRED`). A second administrator must.
4. Every create, edit, verify and un-verify is audited with **masked** numbers (`****5678`), never the full value.
Only people holding `channels:manage` (both roles require SMS two-step verification in production) can alter where donations are sent.

## Admin lists: "recently edited first"
Every module's list accepts `sort=updated` (most recently edited first, drafts included). The admin screens use it, because the publish-date sorts push never-published drafts to the end. The public lists accept it too and still show only published items.

## Tags
Tags may contain letters, digits, spaces and hyphens from any language, including the combining vowel signs and conjuncts Bangla words need (for example "বন্যা ত্রাণ"). Up to 10 tags, each 1 to 30 characters, stored in lower case.
