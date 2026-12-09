@echo off
setlocal
cd /d "%~dp0"

echo ============================================================================
echo   SMARTCONVERT ML - AUTO SETUP AND LAUNCH WEB APPLICATION
echo ============================================================================

if exist ".venv\Scripts\python.exe" (
    ".venv\Scripts\python.exe" -c "import sys" >nul 2>nul
    if not errorlevel 1 (
        echo [1/2] Checking and auto-installing required packages...
        ".venv\Scripts\python.exe" app.py %*
        goto :DONE
    )
)

python -c "import sys" >nul 2>nul
if not errorlevel 1 (
    echo [1/2] Checking and auto-installing required packages...
    python app.py %*
    goto :DONE
)

py -3 -c "import sys" >nul 2>nul
if not errorlevel 1 (
    echo [1/2] Checking and auto-installing required packages...
    py -3 app.py %*
    goto :DONE
)

echo [ERROR] Python 3.10+ not found. Please install Python and enable "Add Python to PATH".
pause
exit /b 1

:DONE
set "EXIT_CODE=%ERRORLEVEL%"
if not "%EXIT_CODE%"=="0" (
    echo [ERROR] Web application exited with code %EXIT_CODE%.
    if not "%~1"=="--check-only" pause
    exit /b %EXIT_CODE%
)
exit /b 0
