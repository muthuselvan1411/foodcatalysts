# Food Catalysts hosting plan

Checked 14 December 2026. This app runs Node.js, SQLite, PDF rendering and encrypted HLS video processing. The `data/` directory holds the database, books, videos and generated files and must persist across deployments. A VPS is the simplest fit for the current code. A managed platform with a persistent volume could also work, but would need a separate cost and storage review.

## Recommendation for an India launch

The corrected **OVHcloud Singapore VPS-1 + private Cloudflare R2 video storage** layout requires no Worker. The VPS still checks each student's access and sends short-lived redirects; R2 serves the video bytes. Until private R2 playback and uploads are tested, the current site still serves HLS segments from Node, so moving it unchanged onto an OVH Asia VPS-1 could consume its 500 GB high-speed monthly allowance. The PWA installs the site shell; video streaming requires internet. See [ARCHITECTURE_AUDIT.md](ARCHITECTURE_AUDIT.md). Confirm current OVH traffic terms at checkout.

**The owner's selected target is OVHcloud Singapore VPS-1 with private R2 video storage.** It needs staged R2 and playback validation before purchase and cutover. Hostinger KVM 2 remains a comparison point; check current prices and terms before paying. OVH's traffic allowance makes direct R2 video delivery particularly important.

For a shorter commitment, compare a monthly-billed 2 vCPU/4 GB VPS and its bandwidth, storage and email connectivity. Hetzner CX23 in Europe remains cheaper at EUR 5.49/month before VAT and IPv4, but it is farther from Indian students and availability can vary. Hetzner Singapore CPX22 is EUR 26.49/month before VAT and IPv4. Hostinger KVM 2 gives more RAM, disk and included traffic for an India location, though its long prepaid term and CPU-credit policy are tradeoffs. Do not assume any plan handles 1,000 simultaneous video viewers; 1,000 registered students is a different workload.

The site sends email OTP using Gmail SMTP port 587. Confirm outbound SMTP connectivity on the chosen VPS before launch. Hostinger documents port 587/STARTTLS for SMTP troubleshooting. DigitalOcean blocks outbound SMTP ports on Droplets, so that option would need an HTTPS email API such as Resend.

## Video delivery and Bunny Stream

For the owner's current estimate of **under 12 GB of video and about 200 regular students**, a useful upper-bound illustration is 12 GB x 200 complete library viewings = 2.4 TB transferred. Two complete viewings each would be 4.8 TB. If 1,000 different viewers each watched the whole library once, that would be 12 TB and exceed Hostinger KVM 2's advertised 8 TB allowance. Most students may watch only part of the library, so measure real monthly transfer after launch. These examples assume 12 GB is the delivered video size; transcoded renditions and backups can use more storage. The owner clarified that up to 1,000 viewers are spread over a month, not watching simultaneously. Start with Hostinger KVM 2 self-hosted video, monitor monthly transfer and busy-hour playback, and add Bunny Stream if traffic or performance warrants it. A 2-vCPU VPS should still be load-tested before any large live event.

A video is sent again for every viewer. At roughly 0.7 GB for one hour of 720p playback, 100 students watching ten hours each use about 700 GB; 1,000 students watching ten hours each use about 7 TB. Actual use depends on video bitrate and how much each student watches. Video uploads also need disk and CPU for conversion. Hostinger KVM 2 currently includes 8 TB/month, so modest traffic may fit without a separate CDN charge; check how Hostinger handles traffic beyond the allowance.

[Bunny Stream](https://bunny.net/pricing/stream/) advertises free encoding and player, storage from USD 0.01/GB, delivery from USD 0.005/GB and a USD 1 monthly minimum. The lowest delivery rate is its Volume network; [Bunny's Standard network](https://bunny.net/pricing/cdn/) lists Asia/Oceania at USD 0.03/GB. For illustration, 1 TB of playback is about USD 5 on Volume or USD 30 on Standard Asia, plus storage and taxes. Check the Stream calculator and selected regions before buying. Bunny Stream can reduce load on the VPS and simplify video scaling, but it adds a separate usage bill to a VPS whose bandwidth is already included.

The current application stores encrypted HLS video under `data/videos` and serves each segment through `/api/video/` after checking a student's access. Merely putting a Bunny CDN hostname in front of those routes could expose paid files through caching. A Bunny Stream migration needs admin upload/processing changes, a Bunny video ID stored per class, server-issued short-lived playback tokens after the existing entitlement check, a protected player, and a tested migration/backup path. Bunny documents separate [embed and CDN token protection](https://github.com/BunnyWay/documentation/blob/main/stream/security.mdx). Its basic MediaCage protection is not the same as the stronger commercial DRM tier. Keep the current self-hosted path until that integration is built and tested; alternatively the app already supports VdoCipher IDs.

## What must be deployed

- Source code and the complete `data/` folder. Install Linux dependencies with `npm ci --omit=dev`; do not copy Windows `node_modules`.
- A server-only `.env` with the real HTTPS `BASE_URL`, secure cookies, email credentials, Razorpay keys and webhook secret. Never upload the laptop `.env` in a public archive or repository.
- Node.js 22.13+, systemd service, Caddy or Nginx for HTTPS, and a firewall allowing SSH/HTTP/HTTPS.
- Off-server backups of the entire `data/` tree, including books and video files, with a tested restore. Local database backups alone are insufficient. Allow temporary disk room for large video uploads and conversion.

Run `node scripts/launch_check.js` and resolve blocking findings before accepting customers. Razorpay ticket **22370363** concerns test payments that remain `created`; wait for its outcome before treating the payment flow as launch-ready. Do not switch to live keys just to work around a failing test flow.

See [DEPLOY.md](DEPLOY.md) for commands and configuration templates.

## Provider sources

- OVHcloud Asia-Pacific VPS traffic allowance: https://www.ovhcloud.com/en-in/vps/
- Cloudflare R2 pricing and free allowances: https://developers.cloudflare.com/r2/pricing/
- Cloudflare R2 presigned URLs: https://developers.cloudflare.com/r2/api/s3/presigned-urls/

- Hostinger plans, advertised price and prepayment: https://www.hostinger.com/in/vps-hosting
- Hostinger limits and CPU credits: https://www.hostinger.com/support/6976044-parameters-and-limits-of-hosting-plans-in-hostinger/
- Hostinger SMTP guidance: https://www.hostinger.com/support/how-to-fix-smtp-email-sending-errors-on-hostinger/
- Hetzner June 2026 prices: https://docs.hetzner.com/general/infrastructure-and-availability/price-adjustment/
- DigitalOcean SMTP restrictions: https://docs.digitalocean.com/support/why-is-smtp-blocked/
