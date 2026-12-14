#!/usr/bin/env bash
set -euo pipefail
DATA_DIR=${DATA_DIR:-/var/lib/food-catalysts}
warn=0
if ! curl --fail --silent --max-time 5 http://127.0.0.1:3000/healthz | grep -q '"ok":true'; then echo 'WARN: application health check failed'; warn=1; fi
if ! systemctl is-active --quiet foodcatalysts; then echo 'WARN: application service is not active'; warn=1; fi
disk_used=$(df -P "$DATA_DIR" | awk 'NR==2 {gsub(/%/,"",$5); print $5}')
if (( disk_used >= 75 )); then echo "WARN: disk ${disk_used}% used"; warn=1; fi
ram_used=$(free -m | awk '/^Mem:/ {printf "%.0f", 100*$3/$2}')
if (( ram_used >= 85 )); then echo "WARN: RAM ${ram_used}% used"; warn=1; fi
cpu_load=$(cut -d' ' -f1 /proc/loadavg)
cores=$(nproc)
if awk -v l="$cpu_load" -v c="$cores" 'BEGIN {exit !(l/c >= 0.8)}'; then echo "WARN: 1-minute load average is $cpu_load on $cores CPUs"; warn=1; fi
latest=$(find "$DATA_DIR/backups" -maxdepth 1 -type f -name 'platform-*.db' -printf '%T@
' 2>/dev/null | sort -nr | head -1 || true)
now=$(date +%s)
if [[ -z "$latest" ]] || awk -v n="$now" -v t="$latest" 'BEGIN {exit !(n-t > 172800)}'; then echo 'WARN: no database backup in the last 48 hours'; warn=1; fi
# This is an application estimate, not the provider's full network meter.
if [[ -n ${MONTHLY_VIDEO_QUOTA_GB:-} ]]; then
  bytes=$(DATA_DIR="$DATA_DIR" node -e "console.log(require('./lib/usage').current())")
  if awk -v b="$bytes" -v q="$MONTHLY_VIDEO_QUOTA_GB" 'BEGIN {exit !(b >= q*1000000000*0.7)}'; then echo 'WARN: protected video traffic estimate reached 70% of configured allowance'; warn=1; fi
fi
if (( warn == 0 )); then echo 'Health, disk, memory and backup checks passed.'; fi
exit "$warn"
