#!/bin/sh
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "Install Node.js LTS from https://nodejs.org first."; exit 1; }
[ -f node_modules/express/package.json ] || npm install --omit=dev --no-audit --no-fund
[ -f data/platform.db ] || node scripts/first_run.js
OPEN_BROWSER=1 node server.js
