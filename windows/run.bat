@echo off
rem Kirana POS: double-click. Installs the first time (XAMPP's MySQL is the database), then starts.
title Kirana POS
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0run.ps1" %*
if errorlevel 1 pause
