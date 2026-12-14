#!/usr/bin/env bash
set -euo pipefail
# Copy an existing data/ directory to the production persistent location.
# Dry run by default. Stop the old app before --apply so SQLite and uploads do not change.
SOURCE_DATA=${1:?Usage: migrate-data.sh SOURCE_DATA [--apply]}
TARGET_DATA=${TARGET_DATA:-/var/lib/food-catalysts}
[[ -d "$SOURCE_DATA" ]] || { echo "Source data directory is missing." >&2; exit 1; }
[[ -f "$SOURCE_DATA/platform.db" ]] || { echo "Source does not contain platform.db." >&2; exit 1; }
[[ "$(realpath "$SOURCE_DATA")" != "$(realpath -m "$TARGET_DATA")" ]] || { echo "Source and target are the same." >&2; exit 1; }
if [[ -e "$TARGET_DATA/platform.db" ]]; then echo "Target already has a database; refusing to overwrite it." >&2; exit 1; fi
mkdir -p "$TARGET_DATA"
if [[ ${2:-} != --apply ]]; then
  rsync -a --dry-run --itemize-changes "$SOURCE_DATA/" "$TARGET_DATA/"
  echo 'Dry run only. Stop the old app, then repeat with --apply.'
  exit 0
fi
read -r -p "Copy all source data into $TARGET_DATA? Type COPY: " answer
[[ "$answer" == COPY ]] || exit 1
rsync -a "$SOURCE_DATA/" "$TARGET_DATA/"
chown -R foodcatalysts:foodcatalysts "$TARGET_DATA"
echo 'Data copied. Verify files and run the launch check before switching traffic.'
