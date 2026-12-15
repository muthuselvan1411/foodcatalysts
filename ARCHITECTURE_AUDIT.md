# Food Catalysts architecture and implementation status

Updated 14 December 2026 for the owner's latest correction. The product is **one responsive website and installable PWA**. The experimental `android/` directory is outside current scope and has not been changed. No Cloudflare Worker is required. Cloudflare R2 is private video storage only; the VPS continues to run Node, SQLite, FFmpeg, email, entitlement checks and personalized PDF rendering. Razorpay is outside this review at the owner's request.

## Verified existing application

| Component | Current implementation |
|---|---|
| Website | Static HTML/CSS/JavaScript; server-rendered public pages; HLS.js player |
| Backend | Express 5 with account, admin, book, exam, shop, video and student routes |
| Data | SQLite with WAL and busy timeout; persistent `DATA_DIR` holds database, media and backups |
| Identity | Email OTP or password; HttpOnly session cookies; one active device at a time, with logout required before another device signs in |
| Video | FFmpeg creates AES-128 HLS at available 360p/480p/720p levels (optional 1080p); older single-rendition videos remain playable. Local and R2 routes check access for playlists, keys and segments. |
| Books | MuPDF renders pages and burns a personalized student watermark into images on the VPS |
| PWA | Manifest, branded icons, public-only service worker, offline fallback and install/update UI |

## Corrected video path

```text
student/PWA -> VPS: authenticated playlist, segment/key request
VPS -> SQLite: session + course entitlement check
VPS -> student: short-lived R2 presigned GET redirect for segment/key
student/PWA -> private R2 S3 endpoint: encrypted video bytes
```

The VPS processes uploads with FFmpeg and stores processed HLS objects in R2. Cloudflare does **not** process video or run a Worker. The VPS handles authorization and small redirects, while R2 serves large video bytes. Presigned URLs are bearer links: anyone holding one can use it until expiry. They work on R2's S3 API domain, not a custom domain. This is a practical low-cost design but has less control and cache flexibility than an edge authorization service. R2 CORS must allow the website origin for browser playback. Keep the bucket private and disable public `r2.dev` access.

## PWA streaming behavior

The owner requires online streaming with intelligent temporary buffering, **not offline lecture downloads**. The player should retain only a limited HLS.js media buffer while watching, reuse buffered seconds after short rewinds and stop loading when closed. The PWA service worker must continue to exclude media and encryption keys. The Install App feature installs the website shell; lectures require internet access. Browser software cannot reliably prevent recording or provide commercial DRM. The `android/` project is not a dependency.

## Work completed locally

- Saved a consistent SQLite backup in `data/backups`. No original media was deleted.
- Replaced the old mobile-OTP device test with an email-OTP test. It covers logout before moving devices, third-device access after logout and stored last-seen details.
- Added local/R2 private storage adapters and official S3-compatible SDK packages. Local storage and offline presigned URL tests run without Cloudflare credentials.
- Added PWA manifest, icons, service worker, offline fallback, and installation/update UI. The service worker caches public static files only; payment and authenticated content are not cached. Local HTTP checks return 200 for its assets.
- Added a per-video `storage` field (`local` by default). For an explicitly activated R2 video, the existing playlist route reads the small playlist from R2; the segment and key routes check entitlement and redirect to short-lived R2 GET URLs. The local path remains the default and fallback during migration.
- Added a copy-only HLS migration tool with checksum metadata verification and a per-video activation/rollback tool. The migration dry run found seven ready videos, 900 objects and 226,540,813 bytes. It performed no upload, activation or deletion.
- Added direct R2 multipart admin uploads with resumable part listing, signed part URLs and cancellation. Local upload remains available. A persistent single-job SQLite queue processes uploads, retries failures and preserves sources.
- Added adaptive FFmpeg output, variant metadata, master and variant playlist routes, and nested-object R2 migration. New R2 uploads stay private; processed video activates only after upload verification.
- Added online player controls, Auto and available quality choices, bounded HLS buffering, pause/close loading control and watched-time progress. Seeking to the end alone does not complete a lesson.
- Local automated tests cover encoding, queue recovery, progress and presigned URL creation. They do not prove live R2 upload, browser playback or mobile behavior.

## Remaining work

1. Test private R2 CORS and presigned playback with staging credentials; verify every object, then activate videos individually. No real R2 request has been made yet.
2. Test direct multipart uploads, adaptive playback, CORS and short-lived redirects against a private staging R2 bucket. No real R2 request has been made yet.
3. Test desktop Chrome, Android Chrome, installed Android PWA and iPhone Safari on real devices, including throttled playback, seek, resume and logout. Native Safari HLS has Auto playback but the custom quality selector does not expose native levels.
4. Add a safe admin reprocessing action for existing videos. The queue currently handles newly uploaded sources; overwriting a ready video's only working rendition would risk playback, so reprocessing needs a staged output and a controlled switch. Confirm how VdoCipher playback completion should be tracked; its iframe does not expose the local HLS watched-time signals used by the new progress route.
5. Finish VPS deployment, off-server backups, restore and rollback tests. Review eight npm advisories, mainly in the Excel import dependency chain, without untested breaking upgrades.

Do not switch existing media to R2, remove local files, change DNS or purchase hosting until staged playback and restore checks pass.
