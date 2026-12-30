@echo off
setlocal
cd /d "%~dp0"
set "FAMILY_NODE=%~dp0node\node.exe"
"python\python.exe" -I -B -X utf8 "teacher\start.py" --setup-bos
pause
