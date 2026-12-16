@echo off
rem Kirana POS version 2: double-click to install, or to update after replacing the code.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" %*
pause
