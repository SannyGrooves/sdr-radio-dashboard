@echo off
rem Double-click to start the SDR console on Windows 10 / 11 (needs Python 3.7+).
rem It opens Chrome or Edge, and this window then takes commands: start, stop, status, log, doctor, ...
rem The server keeps running when you close the window; type 'stop' to stop it.
rem For finding problems, in a Command Prompt:  start-windows.bat log   keeps an event log in .run\console.log
rem (stays on until:  start-windows.bat nolog).
title SDR console
"%~dp0sdr-console.bat" window %*
