@echo off
cd /d "%~dp0"
echo Installing root, frontend, and backend dependencies...
call npm run install:all
if errorlevel 1 (echo Dependency installation failed. Check your internet connection and Node.js/npm installation. pause & exit /b 1)
echo Starting Skribbl Party...
call npm run dev
pause
