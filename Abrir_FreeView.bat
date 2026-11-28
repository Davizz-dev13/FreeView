@echo off
title FreeView - Graficos en tiempo real
cd /d "%~dp0"
where node >nul 2>nul
if %errorlevel% neq 0 (
  echo.
  echo [ERROR] No se encontro Node.js en tu PC.
  echo Descarga Node.js LTS gratis en: https://nodejs.org/
  echo.
  pause
  exit /b 1
)
echo Iniciando FreeView en http://localhost:3456 ...
node server.mjs
pause
