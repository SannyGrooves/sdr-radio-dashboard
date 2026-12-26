@echo off
rem Double-click to start the SDR server when you log in to Windows 10 / 11, or to stop doing that.
rem In a Command Prompt also:  autostart-windows.bat on   or   autostart-windows.bat off
rem The server then runs without a window and does not open a browser. Moved the v3 folder or installed
rem another Python version? Choose "on" again.
setlocal
title SDR console: start with Windows
set "KEY=HKCU\Software\Microsoft\Windows\CurrentVersion\Run"
set "NAME=SDR console server"
if /i "%~1"=="on" goto on
if /i "%~1"=="off" goto off

reg query "%KEY%" /v "%NAME%" >nul 2>&1
if errorlevel 1 (echo The SDR server does not start with Windows.) else (echo The SDR server starts with Windows.)
echo.
choice /c YNQ /m "Start the SDR server when you log in? Y = yes, N = no, Q = leave it as it is"
if errorlevel 3 exit /b 0
if errorlevel 2 (call :off) else (call :on)
echo.
pause
exit /b

:on
rem pythonw.exe is Python without a window
set "PYW="
set "FIND=import os,sys; p=os.path.join(os.path.dirname(sys.executable),'pythonw.exe'); sys.version_info[0:2] in [(3,n) for n in range(7)] and sys.exit(1); print(p if os.path.exists(p) else sys.executable)"
for /f "usebackq delims=" %%p in (`py -3 -c "%FIND%" 2^>nul`) do set "PYW=%%p"
if not defined PYW for /f "usebackq delims=" %%p in (`python -c "%FIND%" 2^>nul`) do set "PYW=%%p"
if not defined PYW (
  echo Python 3 was not found. Install it once and start this file again:
  echo     winget install Python.Python.3.12
  exit /b 1
)
reg add "%KEY%" /v "%NAME%" /t REG_SZ /d "\"%PYW%\" \"%~dp0tools\sdr-server.py\" --quiet" /f >nul
if errorlevel 1 (
  echo Could not add the SDR server to the startup apps.
  exit /b 1
)
echo The SDR server now starts when you log in. It has no window and does not open a browser.
echo Open the console with start-windows.bat. You can also switch it off in Task Manager, Startup apps.
exit /b 0

:off
reg delete "%KEY%" /v "%NAME%" /f >nul 2>&1
reg query "%KEY%" /v "%NAME%" >nul 2>&1
if not errorlevel 1 (
  echo Could not remove the SDR server from the startup apps.
  exit /b 1
)
echo The SDR server no longer starts with Windows. A server that runs now keeps running until you log out.
exit /b 0
