# New Talents AI Protection & Content Monitoring System

Content-protection dashboard for https://newtalentsg.co.rw. Stack: Next.js App Router, JavaScript, React, Firebase Client SDK, Cloud Firestore, Firebase Auth, native JS algorithms. No Prisma/Redis/BullMQ/SQL/Mongo/Supabase, no external AI or paid APIs, no `.env` files, no `process.env`.

## Honest scope
- **Rule-based, not AI.** Similarity uses shingles, Jaccard, containment, MinHash, Levenshtein and paragraph matching. Moderation uses configurable keyword/phrase/combination rules plus human review. Scores are investigation signals, **not legal proof**.
- **Not the whole internet.** Detection covers registered websites, submitted URLs, and their sitemaps/RSS feeds. There is no search-engine index.
- **Translation** is not understood. Only a weak signal (shared names/numbers) is reported when lexical similarity is low.
- **Images:** aHash/dHash detect exact copies, resizes, recompression and slight edits, not heavy crops or edits.
- **Dates:** claimed, corroborated and first-detected dates are kept separate. The earliest site is never assumed to be the author.

## Setup
1. `npm install`
2. Firebase console: create a project; enable **Authentication → Sign-in method → Anonymous** and **Firestore**.
3. Paste your web app config into `firebase/config.js` (replace the `YOUR_*` placeholders). Never add service-account keys.
4. Deploy rules and indexes: `firebase deploy --only firestore:rules,firestore:indexes` .
5. **Open access:** there is no login and no admin list. Every visitor automatically gets an anonymous Firebase session and can use the whole dashboard.
6. `npm run dev`, open `/dashboard`.
7. In the dashboard: *Settings* (selectors/thresholds) → *Moderation → Store default rules* → *Articles → Sync* → *External Websites → add* → *Scan*.

Extraction selectors are configurable because the site's HTML is not assumed. Inspect an article page and set the content selector (e.g. `.entry-content`). If extraction fails, use **Manual import**.

## Architecture
| Engine | Modules |
|---|---|
| Article management | `services/article-service.js`, `lib/extractor.js` |
| Copyright detection / text similarity | `lib/copyright-engine.js`, `lib/similarity.js`, `lib/fingerprint.js`, `lib/text-normalizer.js`, `services/copyright-service.js` |
| Website monitoring | `lib/crawler.js`, `app/api/discover`, `services/website-service.js` |
| Original source | `lib/source-detector.js` |
| Moderation | `lib/moderation-engine.js`, `services/moderation-service.js` |
| Image | `lib/image-engine.js`, `services/image-service.js`, `app/api/fetch-image` |
| Evidence / reports | `lib/report-builder.js`, `lib/csv.js`, `services/report-service.js` |
| Notifications | `services/notification-service.js`, `hooks/useNotifications.js` |
| Analytics | `app/dashboard/analytics` (Firestore aggregation counts) |
| Session | `firebase/auth.js` (anonymous), `hooks/useAuth.js`, `lib/server-auth.js`, `firestore.rules` |
| Database | `firebase/firestore.js`, `lib/schema.js` |

**Flow:** the browser calls protected Route Handlers (`/api/fetch-article`, `/api/discover`, `/api/fetch-image`, `/api/check-site`) with its Firebase ID token. The server does only what the browser cannot: SSRF-safe fetching and HTML extraction. Comparison runs locally and results are written to Firestore under security rules. No Admin SDK is needed.

## Security
- **OPEN ACCESS WARNING:** anyone with the site URL can use the dashboard, run scans and edit/spam monitoring data. Controls that remain: a valid Firebase session is required by the API and Firestore; per-user and per-IP rate limits; SSRF protection; append-only logs; immutable history; no deletes of reports. For a public deployment, restore the admin allow-list (see the admin-protected version) or put the site behind your host's access control.
- **SSRF:** http/https on ports 80/443 only; blocked hostnames; DNS answers validated **at connect time** (blocks private/loopback/link-local/ULA/mapped IPv6 and defeats DNS rebinding); each redirect re-validated (max 4); 10–12 s timeout; 2.5 MB HTML / 6 MB image limits; `robots.txt` respected with crawl-delay (minimum 1 s per host).
- Rate limiting (in-memory per instance), request size limits, input validation, CSV formula-injection protection, React output escaping, audit logging (uid of the anonymous session), security headers.

## Firestore collections
Required fields and types are enforced before every write by `lib/schema.js` (`validateDocument`). IDs link documents: `articleFingerprints/{articleId}`, `articleVersions/{articleId}_{n}`, `similarityMatches/{articleId}_{sourceId}`, `copyrightReports/{articleId}_{sourceId}` (same ID as the match), `moderationReports/article_{articleId}`, `scanJobs/job_{hash(type:target)}`.

| Collection | Purpose / key fields |
|---|---|
| users, admins | identity, (unused in open-access mode) |
| articles | `url,canonicalUrl,title,content,contentHash,versionCount,claimedPublishedAt,moderationStatus,firstSeenAt,lastSyncedAt` |
| articleVersions | immutable `articleId,version,contentHash,content` |
| articleFingerprints | `sha256,tokenCount,shingleK,minhash[]` |
| externalSources | external pages: `url,domain,title,content,contentHash,claimed dates,httpLastModified,firstDetectedAt` |
| similarityMatches | per pair scores: `textSimilarity,titleSimilarity,paragraphSimilarity,classification,flags,status` |
| copyrightReports | match + passages + evidence + `sourceInvestigation`, `status`, `adminNotes` |
| moderationReports / moderationRules | queue and editable rules (`combo` stored as a JSON string) |
| monitoredWebsites | `baseUrl,crawlIntervalMinutes,maxPages,status,lastScanAt,sitemapUrls,feedUrls` |
| scanJobs / scanHistory | job state (`pending/running/completed/failed`, `retryCount`, `error`) and results |
| imageFingerprints / imageMatches | `aHash,dHash,byteSha256` and match distances |
| notifications, adminLogs, systemSettings(`main`) | alerts, audit trail, thresholds/selectors |

**Pagination:** every list uses cursor pagination (`startAfter` + `limit`, ≤100). **Counts** use `getCountFromServer`. Filter+sort combinations are listed in `firestore.indexes.json`. Writes that must be atomic use transactions (article upsert/versioning, job enqueue/claim); bulk writes use batches. The top-bar search filters the loaded records only.

## Scanning and scheduling
- **Manual:** one article, one website, all websites, one URL, article images (Articles / Websites / Copyright pages).
- **Job tracking:** `scanJobs` with duplicate prevention (deterministic ID + transaction), atomic claim, retries (max 2) and error messages. **Firestore does not execute jobs**; the dashboard does.
- **Automatic:** *Run due scans* (Overview/Copyright) runs websites whose interval elapsed and retries failed jobs. Settings can enable auto-run every 15 minutes **while a dashboard tab is open**. There is no server-side scheduler, because all protected routes require an administrator token and no secrets are stored. For unattended operation, keep one dashboard tab open on a always-on machine, or click *Run due scans* on a routine.
- On serverless hosts the rate limiter and robots cache are per instance, and long crawls may need a higher function time limit (`maxDuration` is set to 60 s on discovery).

## Tests
`npm test` (Node's built-in runner, no extra dependencies) covers normalization, SHA-256, exact/partial/modified matching, rearranged paragraphs, scoring, moderation rules, URL validation and SSRF IP checks, rate limiting, Firestore data validation, report generation, source investigation, CSV safety, image hashing, extraction, sitemap/RSS parsing and robots.txt.

## Known limitations
- `next build` was not run in the authoring environment (no network); all files were syntax-checked with esbuild and all imports resolved. Run `npm install && npm run build` and fix anything your Next version reports.
- Image decoding uses browser canvas, so image scans run from the dashboard in a browser.
- HTML extraction is a lightweight parser, not a full browser. JavaScript-rendered pages are not executed.
