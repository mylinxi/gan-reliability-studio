@echo off
setlocal
cd /d "%~dp0"

echo Starting backend in this window...
echo If there is any error, it will stay visible here.
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found. Please install Node.js first.
  pause
  exit /b 1
)

where npm.cmd >nul 2>nul
if errorlevel 1 (
  echo npm.cmd was not found. Please reinstall Node.js.
  pause
  exit /b 1
)

for /f %%V in ('node -p "process.versions.node"') do set "NODE_VERSION=%%V"
for /f %%M in ('node -p "process.versions.node.split('.')[0]"') do set "NODE_MAJOR=%%M"
if not "%NODE_MAJOR%"=="24" (
  echo This launcher currently expects Node 24 LTS.
  echo Found Node.js v%NODE_VERSION%.
  echo Please switch to Node 24 and run this launcher again.
  pause
  exit /b 1
)

cd /d "%~dp0"
npm.cmd start

echo.
echo The backend process has stopped.
pause
