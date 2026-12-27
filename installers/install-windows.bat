@echo off
rem Double-click to install the SDR console on Windows 10 / 11. The work is done by install-windows.ps1 in this folder.
rem Options: install-windows.bat -Yes -NoStart -NoBrowser -NoDriver -Uninstall
setlocal
title Install the SDR console
rem an empty PSModulePath keeps PowerShell 7 modules out of PowerShell 5
set "PSModulePath="
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-windows.ps1" %*
set "code=%errorlevel%"
rem started by a double-click: keep the window open to read the result
echo %cmdcmdline% | find /i "/c" >nul && if "%~1"=="" pause
exit /b %code%
