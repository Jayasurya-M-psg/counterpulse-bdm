@echo off
title CounterPulse - BDM Field Companion
cd /d "%~dp0"

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo Node.js is not installed. Opening standalone browser version instead...
  if exist "dist\index.html" (
    start "" "dist\index.html"
    exit /b 0
  )
  echo Please install Node.js 18+ from https://nodejs.org/
  pause
  exit /b 1
)

echo Starting CounterPulse at http://localhost:3000 ...
start "" cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:3000"
node server.js
pause
