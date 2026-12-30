@echo off
setlocal
set "PY=%FAMILY_PYTHON%"
if "%PY%"=="" if exist "%~dp0..\.venv\Scripts\python.exe" set "PY=%~dp0..\.venv\Scripts\python.exe"
if "%PY%"=="" set "PY=python"
"%PY%" -B -X utf8 "%~dp0start.py" %*
exit /b %errorlevel%
