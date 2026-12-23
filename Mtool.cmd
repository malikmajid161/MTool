@echo off
rem Opens Mtool in a window of its own. Close this black window to stop it.
title Mtool
cd /d "%~dp0"
where node >nul 2>nul || (echo Mtool needs Node.js 22.18 or newer. Install it from https://nodejs.org and open Mtool again.& pause & exit /b 1)
set MTOOL_WINDOW=1
call npm start --silent -- %*
if errorlevel 1 pause
