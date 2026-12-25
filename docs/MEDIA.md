# Media APIs (Phase 4)

Images, PDFs and videos are stored in **Cloudinary**; MongoDB only holds references. Every file goes through a registry (`MediaAsset`) that records who uploaded it and what it is attached to.

## Rules that protect the system
| Rule | How |
|---|---|
| Only real images/PDFs | The server reads the file's **first bytes** (JPEG, PNG, WebP, PDF). Filename and declared type are ignored, and the two must agree. SVG (can carry script), GIF, executables and HTML are refused with 415 |
| Size limits | Images 5 MB, PDFs 10 MB, up to 10 files per request. Videos up to 200 MB, enforced after upload (oversize files are deleted) |
| No path traversal | Nothing is written to the server's disk. Storage names are random (`iqra/images/<32 hex>`); the client's filename is never used |
| Upload frequency | 40 upload requests per 15 minutes per administrator. Sign-in and permission are checked before the upload is read |
| Decompression bombs | Images over 100 megapixels are rejected and deleted |
| Privacy | Delivered images use `f_auto,q_auto`, which also drops EXIF data such as GPS positions |
| Own files only | Content may reference only files **you uploaded**, that are **not in use**, with the **exact URL issued** for them. Anything else gets one generic 422, so nobody can learn which files exist |
| One owner per file | Each file belongs to at most one item. Replace or remove it, or delete the item, and the file is deleted from Cloudinary too |
| No orphans | Unused uploads older than 24 h and unfinished video slots older than 2 h are removed by `npm run media:cleanup` (run it daily) |

## Endpoints
| Method and path | Permission | Purpose |
|---|---|---|
| `POST /media/images` | media:upload | One image, multipart field `file`. Returns `{ id, url, publicId, width, height }` |
| `POST /media/documents` | media:upload | One PDF, field `file`. Returns `{ id, url, publicId, bytes }` |
| `POST /media/video-signature` | videos:upload | Signed fields for a direct browser-to-Cloudinary video upload |
| `DELETE /media/:id` | media:upload | Delete an upload that is not in use (uploader or SUPER_ADMIN) |
| `GET /gallery`, `GET /gallery/:id` | public | Published photos. Filters `category`, `event`, `search`, `sort`, pagination |
| `POST /gallery` | gallery:upload | Multipart, field `images` (up to 10) plus `titleEn`, `titleBn?`, `descriptionEn?`, `descriptionBn?`, `category`, `event?`. Creates one DRAFT per image |
| `PATCH /gallery/:id`, `DELETE /gallery/:id` | gallery:update / delete | Text, category, event. The image itself cannot be swapped: delete and upload again |
| `GET /gallery/manage` and the publish, unpublish, archive, submit, reject routes | as in CONTENT.md | Same workflow as other content |
| `GET /videos`, `GET /videos/:id` | public | Published videos |
| `POST /videos` | videos:upload | JSON. YouTube: `{ videoType: "YOUTUBE", url, title, category }`. Cloudinary: `{ videoType: "CLOUDINARY", publicId, title, category }` |
| `PATCH /videos/:id`, `DELETE /videos/:id` | videos:update / delete | Title, description, category only. The source cannot change |

Photo categories: RELIEF, EDUCATION, COMMUNITY, EVENTS. Video categories: DOCUMENTARY, ACTIVITY, EVENT.

## Using an upload in content (news, events, ...)
1. `POST /media/images` returns `{ id, url, publicId, width, height }`.
2. Send that object as the image field (for example `featuredImage`). Extra keys such as `id` are ignored.
3. Use it within 24 hours, once. Replacing or clearing the field later deletes the old file.

## Videos
**YouTube.** Paste a normal link. The API accepts only https links on YouTube's own hosts (`youtube.com`, `youtu.be`, `youtube-nocookie.com`) and reduces them to the 11-character video id. Pasted `<iframe>` HTML, look-alike domains, `http`, `javascript:` and playlists are rejected. Public responses give `youtubeId` and `embedUrl` (privacy-friendly `youtube-nocookie.com`); the frontend builds the player itself.

**Cloudinary-hosted** (large files go straight from the browser, not through this server):
1. `POST /media/video-signature` returns `{ publicId, uploadUrl, fields, maxBytes, allowedFormats }`.
2. The browser POSTs the file to `uploadUrl` as `multipart/form-data` with all `fields` plus `file`.
3. `POST /videos` with `{ videoType: "CLOUDINARY", publicId, ... }`. The API asks Cloudinary whether the file arrived, checks format (mp4, webm, mov) and size, then saves it with derived `videoUrl` and `thumbnail`. You may hold at most 5 unfinished slots.

## Responses shaped for the frontend
- Photo: `{ id, src, srcSet, thumbnail, width, height, alt, title, description, category, event, date }`, matching the frontend's `GalleryPhoto` (lower-case category; `alt` has both languages).
- Video: `{ id, videoType, youtubeId, embedUrl, src, thumbnail, title, description, category, duration, date }`, matching `GalleryVideo`. `src` is set for Cloudinary videos (use a `<video>` tag).

## Cloudinary setup
1. Create an account, copy **cloud name**, **API key** and **API secret** (Settings > API Keys) into `CLOUDINARY_*`. The secret stays on the server only.
2. Recommended hardening in the Cloudinary console: enable **strict transformations** (so only the delivery URLs this API builds are allowed), restrict allowed upload formats in an **upload preset**, and set a maximum file size on that preset as a second guard for videos.
3. Set a **billing/usage alert** so abuse shows up quickly.
4. Schedule `npm run media:cleanup` daily (cron or your host's scheduled jobs).

Without Cloudinary credentials the media endpoints answer 503 and the rest of the API keeps working. Production refuses to start without them.

## Known limits
- Uploads pass through server memory (a few MB at a time, capped by the limits above). Large videos avoid this by going directly to Cloudinary.
- The rate limiter and the pending-slot limit are per instance and per account respectively; use a shared store (Redis) when running several instances.
- Malware scanning is not included. Allowed types are limited to images and PDFs, which Cloudinary processes, but consider a scanning step if PDFs will be shared widely.
