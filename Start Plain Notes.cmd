@echo off
setlocal
title Plain Notes
set "APP=%~dp0"
set "NODE=%APP%runtime\node.exe"
if not exist "%NODE%" set "NODE=node.exe"
"%NODE%" --version >nul 2>nul
if errorlevel 1 (
  echo Node.js 24 is required for the source checkout.
  echo Use the Windows portable ZIP, or install Node.js 24 LTS from nodejs.org.
  pause
  exit /b 1
)
"%NODE%" "%APP%src\launch.mjs" --open --app-window
if errorlevel 1 pause

