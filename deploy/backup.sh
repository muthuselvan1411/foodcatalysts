#!/usr/bin/env bash
set -euo pipefail
APP_DIR=${APP_DIR:-/opt/food-catalysts/current}
DATA_DIR=${DATA_DIR:-/var/lib/food-catalysts}
BACKUP_REMOTE=${BACKUP_REMOTE:-}
exec 9>"$DATA_DIR/.backup.lock"
flock -n 9 || { echo 'Another backup is running.' >&2; exit 1; }
cd "$APP_DIR"
DATA_DIR="$DATA_DIR" node -e "console.log(require('./lib/backup').backupNow())"
latest=$(find "$DATA_DIR/backups" -maxdepth 1 -type f -name 'platform-*.db' -printf '%T@ %p\n' | sort -nr | head -1 | cut -d' ' -f2-)
DATA_DIR="$DATA_DIR" BACKUP_DB="$latest" node -e "const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync(process.env.BACKUP_DB);const result=db.prepare('PRAGMA integrity_check').get();db.close();if(result.integrity_check!=='ok')process.exit(1);console.log('Database backup integrity: ok')"
if [[ -n "$BACKUP_REMOTE" ]]; then
  command -v rclone >/dev/null || { echo 'rclone is required for BACKUP_REMOTE.' >&2; exit 1; }
  rclone copy "$DATA_DIR" "$BACKUP_REMOTE/data" --exclude '/platform.db*' --exclude '/cache/**' --exclude '/video-uploads/**' --exclude '/.backup.lock'
  echo 'Off-server data copy completed.'
else
  echo 'No BACKUP_REMOTE configured: only the local database snapshot was created.'
fi
