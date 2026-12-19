@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0" || exit /b 1
title 杰哥扑克 - 启用 Pages 固定入口
if not exist "node_modules\qrcode\package.json" (
  call npm.cmd ci --no-fund --no-audit
  if errorlevel 1 goto done
)
if not exist "gateway\node_modules\wrangler\bin\wrangler.js" (
  call npm.cmd ci --prefix gateway --no-fund --no-audit
  if errorlevel 1 goto done
)
node pages/setup.mjs
:done
pause
