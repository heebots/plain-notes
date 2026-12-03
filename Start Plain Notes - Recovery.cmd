@echo off
setlocal
title Plain Notes - Recovery
set "PLAIN_NOTES_PORT=0"
set "PLAIN_NOTES_STOP_ON_STDIN="
echo Keep this window open while using Plain Notes.
echo When the startup address appears below, open it in Chrome or Edge.
echo.
"%~dp0runtime\node.exe" "%~dp0src\launch.mjs"
if errorlevel 1 (
  echo.
  echo Plain Notes could not start. The error is shown above.
  pause
)
