# Scaling and VPS migration

The initial design is one Node process, SQLite WAL, protected HLS from disk, and a persistent `DATA_DIR`. The estimate is about 200 regular students and up to 1,000 different viewers over a month, not at once. Monitor real peak traffic and CPU before promising a concurrency target.

## First scale vertically

If video encoding, PDF rendering or peak response times slow down, move to 4 vCPU/8 GB RAM and more storage. Keep the same `DATA_DIR` path. Use the VPS provider's documented resize process; some changes need a reboot or a separate disk expansion. Back up and test restore first. On a 40 GB disk, watch space before each large video upload because temporary input and output coexist.

## Add video delivery later

The app currently checks each student's access and serves encrypted HLS segments from `/api/video/`. Moving delivery to Bunny Stream requires an explicit code integration for uploads, video IDs, signed short-lived playback, and the player. Do not cache the existing paid segment URLs publicly. Keep a copy of video content and HLS keys until migration is complete. See [HOSTING_PLAN.md](HOSTING_PLAN.md) for costs.

## Move to another VPS

Prepare the new server and application release. Make an online database snapshot plus an off-server media copy, restore them to the new server, and test privately using a temporary hostname. For the final move, pause uploads and purchases on the old server, make a final snapshot and media sync, start the new server, run health checks and sample paid-content access, then change DNS. Keep the old server untouched until the new one is verified. DNS rollback only redirects traffic; reconcile any writes made on the new server before switching back.

## Code releases and database migrations

Make a database snapshot before each code update. Change the `/opt/food-catalysts/current` symlink to a new release while the service is stopped, then start and test. A previous code release can be selected again if the database schema remains compatible. This app applies schema changes on startup, and a code rollback does not reverse them. If a schema migration is incompatible, restore the matching database snapshot only after explicitly accounting for student writes made since that snapshot.

## Load test before a large event

Use test accounts and a non-production copy. Try 10, 25, 50, then 100 concurrent readers/viewers if earlier runs pass. Measure p95 API response time, errors, RAM, CPU, disk, SQLite lock errors and video segment delays while one video encodes. Do not run uncontrolled load tests against live students. No 100-concurrent or 1,000-concurrent result has been established yet.
