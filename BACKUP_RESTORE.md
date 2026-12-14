# Food Catalysts backup and restore

`DATA_DIR` is the permanent source of truth. It contains `platform.db`, uploaded PDFs, HLS video segments and encryption keys, public uploads, and generated files. The app's own daily backup creates consistent SQLite snapshots under `data/backups`; it does not copy the media files.

## Daily backup

1. Run `bash /opt/food-catalysts/current/deploy/backup.sh` as the `foodcatalysts` user. The script uses SQLite `VACUUM INTO` through the app's backup module, then runs `PRAGMA integrity_check` on the new snapshot.
2. Configure `BACKUP_REMOTE` to an **encrypted** rclone remote, for example `crypt:food-catalysts`, to copy the permanent files and snapshots incrementally. Without it, the script warns that only the local database snapshot was made. The remote must have enough space for uploaded media and retained snapshots.
3. Schedule this daily using your VPS scheduler. Check the exit status and logs. Periodically check that the remote contains the new snapshot and the video `enc.key` files.
4. Store a separate protected copy of `/etc/food-catalysts/production.env`. It contains login and email credentials; do not put an unencrypted copy in a public backup bucket or source repository.

The script excludes live `platform.db`, `platform.db-wal`, `platform.db-shm`, regenerated PDF cache, and unfinished video uploads. Keep the original completed media files and HLS encryption keys. Do not delete old off-server media merely because it is absent in a later sync.

## Restore rehearsal or disaster recovery

1. Provision an empty VPS and install the same Node major version and dependencies. Keep the public site offline or block writes during the final restore.
2. Restore the off-server `data/` copy into a **new, empty** `/var/lib/food-catalysts` directory. Select the latest validated `data/backups/platform-*.db` snapshot and copy it to `data/platform.db`. Remove any `platform.db-wal` and `platform.db-shm` from the restored copy if present; the backup script does not copy them.
3. Restore `/etc/food-catalysts/production.env` through a secure channel. Set `DATA_DIR`, `BASE_URL` and other server-specific values. Preserve the original secrets when restoring an existing production site.
4. Start the service and run `deploy/health-check.sh` and `node scripts/launch_check.js`. Test a book page and protected video to confirm both media and HLS keys are present.
5. Point DNS to the recovered server only after the checks pass. For a planned migration, stop writes on the old server and make a final backup before changing DNS.

Restore to an isolated test VPS first when possible. A database snapshot and media copy taken at different times can refer to a file that was added between copies; make the final media sync after the database snapshot and verify the referenced files. Never overwrite the current production directory without a separate rollback copy and explicit operator confirmation.
