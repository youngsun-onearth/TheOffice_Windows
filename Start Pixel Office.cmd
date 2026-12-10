@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 22.12+ or 24 LTS is required. Install Node.js and try again.
  pause
  exit /b 1
)
if not exist "node_modules\.package-lock.json" (
  call npm ci
  if errorlevel 1 goto failed
)
call npm run build
if errorlevel 1 goto failed
call npm start
if errorlevel 1 goto failed
exit /b 0
:failed
echo Pixel Office could not start. See the error above.
pause
exit /b 1
