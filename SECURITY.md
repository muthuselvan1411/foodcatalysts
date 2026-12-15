# Production security notes

This audit excludes payment investigation at the owner's request.

## Existing protections verified in code

- Session cookies are HttpOnly and SameSite Strict; production must set `COOKIE_SECURE=true` behind HTTPS.
- Email OTP has expiration and rate limits. Mobile OTP endpoints are disabled.
- Admin routes use `requireAdmin`. Protected book/video routes require a signed-in user and check entitlements before returning content.
- The public static directory is `public/`. Private SQLite data, PDFs, HLS segments and encryption keys live under `DATA_DIR`, outside that static directory on the VPS.
- Upload routes enforce file size limits; PDF and image headers are checked. The app sets CSP, frame, content type, referrer and permissions headers.
- SQLite queries use prepared statements for user-controlled values. SQLite WAL and a busy timeout are enabled.
- A login from another device is refused while an active session exists. The student must log out on the current device first; expired sessions no longer block access. There is no lifetime cap on recorded devices. Device label, first and last seen time, last IP and user-agent are stored. A browser cookie is not a tamper-resistant device identity.

## Deployment controls

- Use the dedicated `foodcatalysts` Linux user, the restricted environment file and the systemd unit in `deploy/`.
- Bind Node to `127.0.0.1`; let Caddy handle public HTTPS. Firewall only SSH, HTTP and HTTPS.
- Keep `/etc/food-catalysts/production.env`, database, books, video keys and backups out of source archives and public directories.
- Test an actual restore before inviting students. Use an encrypted off-server backup remote.
- Run `node scripts/launch_check.js` after configuration changes. Inspect service logs and the admin-only Server usage section.

## Measured limits and remaining work

- PDF rendering uses MuPDF in the Node process and can block requests on a busy 2-vCPU server. The open-document cache is bounded, but it has not been load-tested at 25-100 concurrent readers.
- Large uploads first arrive in a temporary directory, then move to persistent data. Ensure the VPS has free temporary and final disk space. The video route now rejects a processing job if final disk space is too low, but incoming multipart data can still fill `/tmp` before that check runs.
- The video traffic counter measures bytes from the protected HLS segment route only. It is an estimate, not the provider's total bandwidth meter. The host dashboard remains the source of truth for billing.
- HLS AES-128 and entitlement checks deter casual sharing; this is not a guarantee against recording or determined extraction. The optional VdoCipher integration has a different protection model.
- The product is a website/PWA. Browser software cannot reliably prevent screenshots, system screen sharing or recording. The old focus-loss and timed window-size shields were removed because they hid content after capture without protecting the captured image. Paid PDF pages remain personalized with server-rendered watermarks; video has a moving viewer watermark. A native Android app using `FLAG_SECURE` can make its own activity blank in screenshots and non-secure displays, but the experimental `android/` project is outside current scope.
- Offline lecture downloads are outside the approved scope. The PWA stores only its public shell; HLS.js may temporarily buffer nearby video while an authorized student watches online. No persistent media library or offline licence is planned.
- The PWA service worker caches public static assets and an offline message only. Authenticated APIs, payment responses, book pages, HLS segments and keys remain network-only.
- For R2-stored videos, the VPS checks session and entitlement before redirecting each protected segment/key request to a short-lived presigned GET URL. Such a URL can be shared until it expires. The R2 bucket must remain private and require exact-origin CORS for browser playback.
- Linux service, firewall, TLS, backup scheduler, SMTP connectivity and a restore rehearsal require a real VPS and have not been verified locally.
