@echo off
title Uninstall NIYAMO Biometric Cloud Bridge
color 0E

net session >nul 2>&1
if %errorlevel% neq 0 (
    echo Requesting Administrator privileges to stop and remove NIYAMO Biometric Sync...
    powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
    exit /b
)

echo Stopping and removing Scheduled Task NIYAMO-Biometric-Sync...
powershell -NoProfile -Command "Stop-ScheduledTask -TaskName 'NIYAMO-Biometric-Sync' -ErrorAction SilentlyContinue; Unregister-ScheduledTask -TaskName 'NIYAMO-Biometric-Sync' -Confirm:$false -ErrorAction SilentlyContinue"

echo Removing Windows Firewall rule 'NIYAMO Biometric TCP 5005'...
netsh advfirewall firewall delete rule name="NIYAMO Biometric TCP 5005" >nul 2>&1

echo.
echo [DONE] NIYAMO Biometric Sync service and firewall rule removed.
echo Note: Your config.env and log files in sync-agent\ were preserved.
pause
