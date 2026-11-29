@echo off
title NIYAMO Biometric Cloud Bridge - One-Click Installer
color 0B

:: Check for Administrator privileges and auto-elevate via UAC if needed
net session >nul 2>&1
if %errorlevel% neq 0 (
    echo Requesting Administrator privileges to configure Firewall and Auto-Start service...
    powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
    exit /b
)

echo ============================================================================
echo   NIYAMO BIOMETRIC CLOUD BRIDGE - ONE-CLICK SERVER PC SETUP
echo ============================================================================
echo.

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Setup-NIYAMO-Biometric-Sync.ps1"
set EXIT_CODE=%errorlevel%

echo.
if %EXIT_CODE% equ 0 (
    echo [DONE] Setup finished successfully. You may close this window.
) else (
    echo [FAILED] Setup encountered an issue (exit code %EXIT_CODE%). Review messages above.
)
pause
exit /b %EXIT_CODE%
