@echo off
REM ============================================================
REM   游戏素材爬虫服务 - 一键启动 (Windows)
REM   阶段二: 监听 :7788, 供前端"一键抓取"按钮调用
REM ============================================================
setlocal
set "PATH=C:\Program Files\nodejs;%PATH%"
cd /d "%~dp0"
title 游戏素材爬虫服务 :7788
echo ============================================================
echo   游戏素材爬虫服务 (Game Material Crawler Service)
echo ============================================================
echo   工作目录: %CD%
echo   端口:     7788
echo   退出:     Ctrl + C
echo ============================================================
node server.js
echo.
echo [start.bat] 服务已退出, 错误码 %ERRORLEVEL%
pause
endlocal
