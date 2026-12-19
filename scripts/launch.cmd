@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0.." || exit /b 1
title 杰哥扑克
node -e "let [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||a===22&&b>=13?0:1)" >nul 2>&1
if errorlevel 1 (
  echo 请先安装 Node.js 22.13 或以上版本。
  goto fail
)
if not exist "node_modules\.bin\tsx.cmd" (
  echo 正在安装项目依赖…
  call npm.cmd ci --no-audit --no-fund
  if errorlevel 1 goto fail
)
call npm.cmd run build
if errorlevel 1 goto fail
node --import tsx app/main.ts --open %1
if errorlevel 1 goto fail
exit /b 0
:fail
echo 请查看上方提示。按任意键退出。
pause >nul
exit /b 1
