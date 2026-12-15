# Deploy Food Catalysts on one Ubuntu VPS

The corrected architecture is one website/PWA on a VPS with private Cloudflare R2 **video storage only**. No Cloudflare Worker or native Android app is required. This guide still describes the working single-VPS path; do **not** set `STORAGE_PROVIDER=r2` or remove local media solely from this guide. R2 redirects, direct multipart upload, adaptive processing and smart online playback are implemented locally but require live staging validation. Lectures require internet access. See [ARCHITECTURE_AUDIT.md](ARCHITECTURE_AUDIT.md) for actual progress.

For the separate Cloudflare staging procedure and its current limitations, see [CLOUDFLARE_SETUP.md](CLOUDFLARE_SETUP.md).

This guide prepares the current Node.js/SQLite app for a provider-independent VPS. It has **not** been run on a purchased server. Replace `learn.yourdomain.com` with your domain. Keep the laptop `.env` and `data/` private. See [HOSTING_PLAN.md](HOSTING_PLAN.md) for sizing and costs.

Before transferring the release, run `npm test` (`npm.cmd test` in PowerShell). The suite uses temporary data folders and includes email login, purchases, signed Razorpay webhooks, refunds, access rules, PDFs, tests, and encrypted video playback. It does not send a real payment or verify the deployed domain.

## Directory layout

- `/opt/food-catalysts/releases/initial/`: application code and Linux dependencies.
- `/opt/food-catalysts/current`: symlink to the active release.
- `/var/lib/food-catalysts`: permanent database, PDF books, HLS videos, encryption keys, caches and uploads (`DATA_DIR`).
- `/etc/food-catalysts/production.env`: server-only environment values.

Source releases can be replaced without moving or deleting `DATA_DIR`. The app already reads an absolute `DATA_DIR`; no code path rewrite is needed.

## 1. Provision and install

Choose Ubuntu 24.04 with at least 2 vCPU and 4 GB RAM. Add a DNS A record for `learn` pointing to the VPS IPv4 address. Connect with `ssh root@YOUR_SERVER_IP`, then:

```bash
apt update && apt upgrade -y
apt install -y curl ca-certificates build-essential ffmpeg caddy ufw rsync util-linux
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt install -y nodejs
node -v
ufw allow OpenSSH
ufw allow 80,443/tcp
ufw enable
useradd --system --home /opt/food-catalysts --shell /usr/sbin/nologin foodcatalysts
mkdir -p /opt/food-catalysts/releases/initial /var/lib/food-catalysts /etc/food-catalysts
chown foodcatalysts:foodcatalysts /var/lib/food-catalysts
```

Node must be 22.13 or newer. Do not open port 3000 publicly. Configure an SSH key and turn off root password login after the key works.

## 2. Transfer code and existing data

Use WinSCP or `scp` to copy the project into `/opt/food-catalysts/releases/initial/`, excluding Windows `node_modules`, the laptop `.env`, and `data/`. Copy the current `data/` separately to a temporary staging directory on the VPS. Stop the old app before the final copy. Preserve the complete directory, including `platform.db`, books, videos, keys, public uploads and backups.

From the release directory, dry-run the migration, then apply it:

```bash
cd /opt/food-catalysts/releases/initial
bash deploy/migrate-data.sh /path/to/staged/data
bash deploy/migrate-data.sh /path/to/staged/data --apply
npm ci --omit=dev
ln -s /opt/food-catalysts/releases/initial /opt/food-catalysts/current
```

The migration refuses to overwrite a target database. Check `data/` file counts before removing any staging copy. Do not copy Windows `node_modules`; Linux must install its own native packages. A large video upload needs temporary free space as well as room for the encoded result.

## 3. Configure the app

Create `/etc/food-catalysts/production.env` from [.env.example](.env.example). Set `DATA_DIR=/var/lib/food-catalysts`, `BASE_URL=https://learn.yourdomain.com`, `BIND_HOST=127.0.0.1`, `COOKIE_SECURE=true`, `LIVE_SITE=true`, email OTP settings, and other required values. Use a restricted file:

```bash
cp /opt/food-catalysts/current/.env.example /etc/food-catalysts/production.env
nano /etc/food-catalysts/production.env
chown root:foodcatalysts /etc/food-catalysts/production.env
chmod 640 /etc/food-catalysts/production.env
```

The admin setup script currently needs a unique phone field in the database, even though students sign up by verified email and use email/password or email OTP to log in. Create the admin interactively on the server with the existing command documented in `scripts/create_admin.js`; avoid leaving the password in shell history.

## 4. Start the app and HTTPS

The [systemd unit](deploy/foodcatalysts.service) runs Node as `foodcatalysts` and only allows writes to `/var/lib/food-catalysts` and a private temporary directory. The [Caddyfile](deploy/Caddyfile) is the HTTPS reverse proxy. Replace the domain in the Caddyfile before reloading it.

```bash
cp /opt/food-catalysts/current/deploy/foodcatalysts.service /etc/systemd/system/foodcatalysts.service
cp /opt/food-catalysts/current/deploy/Caddyfile /etc/caddy/Caddyfile
nano /etc/caddy/Caddyfile
systemctl daemon-reload
systemctl enable --now foodcatalysts
caddy validate --config /etc/caddy/Caddyfile
systemctl reload caddy
bash /opt/food-catalysts/current/deploy/health-check.sh
journalctl -u foodcatalysts -n 50 --no-pager
```

Caddy gets a certificate after DNS resolves and ports 80/443 are reachable. Check the public HTTPS site, email OTP, PDF reading and one video upload/playback. Run `node scripts/launch_check.js`; resolve blocking findings before inviting students. Create the Razorpay webhook at `https://learn.yourdomain.com/api/pay/webhook` with the `payment.captured`, `order.paid`, `payment.failed`, and `refund.processed` events, then make one small live purchase and confirm its order, access, invoice, and webhook delivery.

## 5. Backups and updates

The app writes a consistent SQLite snapshot each day. The [backup script](deploy/backup.sh) makes and integrity-checks another snapshot; with `BACKUP_REMOTE` set to an **encrypted rclone remote**, it incrementally copies books, videos, public uploads and completed database snapshots off the VPS. It excludes the live SQLite/WAL files and regenerable PDF cache. Set up a daily systemd timer or cron entry for this script and verify an actual restore. See [BACKUP_RESTORE.md](BACKUP_RESTORE.md).

Install the supplied backup service and timer. It runs at 02:00 in the VPS time zone; set the server time zone or change the timer if needed. Before relying on off-server copies, configure an encrypted rclone remote and put `BACKUP_REMOTE=remote:path` in `/etc/food-catalysts/backup.env` (owned by root, readable by the `foodcatalysts` group). Test access as that service user.

```bash
cp /opt/food-catalysts/current/deploy/foodcatalysts-backup.service /etc/systemd/system/
cp /opt/food-catalysts/current/deploy/foodcatalysts-backup.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now foodcatalysts-backup.timer
systemctl start foodcatalysts-backup.service
journalctl -u foodcatalysts-backup.service -n 30 --no-pager
bash /opt/food-catalysts/current/deploy/monitor.sh
```

The monitor checks health, disk, RAM, load and backup age. Set `MONTHLY_VIDEO_QUOTA_GB` for an optional 70% warning based on the app's video-only traffic estimate. Check the VPS provider dashboard for actual total traffic.

To update code, create a new release directory, upload code (without `data/` or `.env`), run `npm ci --omit=dev`, make a database backup, stop the service, switch `current` to the new release, and start the service. Run the health check and smoke tests. Code rollback does **not** undo database migrations; see [SCALING.md](SCALING.md) before reverting a release.
