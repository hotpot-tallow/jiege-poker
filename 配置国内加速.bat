@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0" || exit /b 1
title 杰哥扑克 · 配置国内加速
node --import tsx scripts/setup-cpolar.mjs
echo.
pause
