# Food Catalysts — Claude Code entry point

Read `HANDOFF_2026-12-14.md` first. It records the current product scope, implemented features, tests, open work, and local setup. The detailed implementation status is in `ARCHITECTURE_AUDIT.md`; deployment and R2 setup are in `DEPLOY.md` and `CLOUDFLARE_SETUP.md`.

Current owner direction:
- One responsive website and installable PWA. Online video streaming only; no offline lecture download or native mobile app work.
- Private Cloudflare R2 for video storage and direct byte delivery; Node/SQLite/FFmpeg/PDF processing on one VPS; no Cloudflare Worker.
- Do not investigate or change Razorpay unless the owner asks again.
- Keep `.env` and `data/` out of Git. Never print or commit credentials or student records.

Follow the owner's new requests over historical notes. Run focused tests for changed behavior and update the handoff when the architecture or deployment status changes.
