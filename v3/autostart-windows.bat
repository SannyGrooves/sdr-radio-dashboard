@echo off
rem Double-click to start the SDR server when you log in to Windows 10 / 11, or to stop doing that.
rem The same as  sdr-console autostart on  and  sdr-console autostart off; also:  autostart-windows.bat on | off
rem The server then runs without a window and does not open a browser. Moved the v3 folder? Choose "on" again.
setlocal
title SDR console: start with Windows
if /i "%~1"=="on" goto set
if /i "%~1"=="off" goto set

call "%~dp0sdr-console.bat" autostart
echo.
choice /c YNQ /m "Start the SDR server when you log in? Y = yes, N = no, Q = leave it as it is"
if errorlevel 3 exit /b 0
if errorlevel 2 (call "%~dp0sdr-console.bat" autostart off) else (call "%~dp0sdr-console.bat" autostart on)
echo.
pause
exit /b

:set
"%~dp0sdr-console.bat" autostart %1
