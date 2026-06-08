@echo off
REM LanDrop — one-click start script for Windows
setlocal EnableDelayedExpansion

cd /d "%~dp0"

echo ==> LanDrop setup
echo     Directory: %CD%

if not exist ".venv" (
    echo ==> Creating Python virtual environment...
    python -m venv .venv
    if errorlevel 1 (
        echo ERROR: Failed to create virtual environment. Is Python installed?
        pause
        exit /b 1
    )
)

echo ==> Activating virtual environment...
call .venv\Scripts\activate.bat

echo ==> Installing dependencies...
python -m pip install --upgrade pip --quiet
pip install -r requirements.txt --quiet

if not exist "shared_folder" mkdir shared_folder

echo ==> Starting LanDrop server...
python app.py

pause
