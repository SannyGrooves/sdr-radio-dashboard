@echo off
rem The command sdr-console for Windows 10 / 11, the same as on a Mac:
rem   sdr-console start | stop | status | open | log | doctor | fix | autostart | update | uninstall
rem Double-click, or no command: a window where you type these commands. All options: sdr-console help
rem The work is done by tools\sdr-console.ps1. (An empty PSModulePath keeps PowerShell 7 modules out of PowerShell 5.)
setlocal
set "PSModulePath="
rem one line: 'update' may replace this file while it runs. 'exit /b' without a number would return 0 to cmd /c
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\sdr-console.ps1" %* & if errorlevel 3 (exit /b 3) else if errorlevel 1 (exit /b 1) else exit /b 0
