@echo off
rem Kirana POS version 2: double-click to start. Keep the window open; close it to stop the POS.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1" %*
if errorlevel 1 pause
