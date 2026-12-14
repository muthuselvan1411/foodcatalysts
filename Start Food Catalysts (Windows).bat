@echo off
title Food Catalysts website
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Install the LTS version from https://nodejs.org and run this file again.
  pause
  exit /b
)
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)"
if errorlevel 1 (
  echo Your Node.js is too old. Install the latest LTS version from https://nodejs.org and run this file again.
  pause
  exit /b
)
if not exist node_modules\express\package.json (
  echo First-time setup: downloading the parts the website needs. This takes 2-5 minutes, once...
  if exist node_modules rmdir /s /q node_modules
  call npm install --omit=dev --no-audit --no-fund
  if errorlevel 1 (
    echo Setup failed. Check your internet connection and run this file again.
    pause
    exit /b
  )
)
if not exist data\platform.db (
  node scripts\first_run.js
  if errorlevel 1 (
    echo First-run setup failed. Send a screenshot of this window to Claude.
    pause
    exit /b
  )
)
echo.
echo  Starting the website... your browser will open by itself in a few seconds.
echo  If it does not, open Chrome and go to http://localhost:3000
echo  Admin login: admin@foodcatalysts.local  /  Admin@12345
echo  Keep this window open while you use the site. Close it to stop the site.
echo.
set OPEN_BROWSER=1
node server.js
pause
