@echo off
rem Double-click to start the SDR console on Windows 10 / 11 (needs Python 3.7+).
rem It opens Chrome or Edge. Close this window to stop.
rem For finding problems, in a Command Prompt:  start-windows.bat log   keeps an event log in .run\console.log
rem (stays on until:  start-windows.bat nolog).
setlocal
title SDR console
cd /d "%~dp0"
py -3 -c "import sys; sys.exit(sys.version_info < (3,7))" >nul 2>&1
if not errorlevel 1 (
  py -3 tools\sdr-server.py --open --quiet %*
  goto end
)
python -c "import sys; sys.exit(sys.version_info < (3,7))" >nul 2>&1
if not errorlevel 1 (
  python tools\sdr-server.py --open --quiet %*
  goto end
)
echo Python 3 was not found. Install it once and start this file again:
echo     winget install Python.Python.3.12
echo or download it from https://www.python.org/downloads/
pause
exit /b 1
:end
if errorlevel 1 pause
