@echo off
setlocal
cd /d "%~dp0"

echo [1/4] Checking Node.js...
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

echo [2/4] Checking whether port 3000 is already listening...
set "PORT_PID="
for /f "tokens=5" %%P in ('netstat -ano ^| findstr /R /C:":3000 .*LISTENING"') do (
  set "PORT_PID=%%P"
  goto :port_in_use
)
goto :start_backend

:port_in_use
echo Port 3000 is already in use by PID %PORT_PID%.
echo This usually means an older backend process is still running.
choice /C YN /N /M "Do you want to stop PID %PORT_PID% and continue? [Y/N] "
if errorlevel 2 (
  echo Please close the old backend window first, then run this launcher again.
  pause
  exit /b 1
)

echo Trying to stop PID %PORT_PID%...
taskkill /PID %PORT_PID% /F
if errorlevel 1 (
  echo Failed to stop PID %PORT_PID% automatically.
  echo You can run: taskkill /PID %PORT_PID% /F
  pause
  exit /b 1
)

timeout /t 1 /nobreak >nul
set "PORT_PID="
for /f "tokens=5" %%P in ('netstat -ano ^| findstr /R /C:":3000 .*LISTENING"') do (
  set "PORT_PID=%%P"
)
if defined PORT_PID (
  echo Port 3000 is still occupied by PID %PORT_PID%.
  pause
  exit /b 1
)

goto :start_backend

:start_backend
echo [3/4] Starting backend in a new window...
start "GaN Reliability Backend" cmd /k cd /d "%~dp0" ^&^& npm.cmd start
if errorlevel 1 (
  echo Failed to start the backend window.
  pause
  exit /b 1
)

echo [4/4] Opening browser...
timeout /t 2 /nobreak >nul
start "" "http://127.0.0.1:3000"

echo.
echo The backend should now be running in another Command Prompt window.
echo If the browser did not open, visit http://127.0.0.1:3000 manually.
echo You can close this launcher window after confirming the backend is running.
pause
