@echo off
rem Kirana POS double-click to install, or to update after replacing the code.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" %*
pause
