@echo off
cd /d "%~dp0"
echo Creating migrations for app...
python manage.py makemigrations app
if %ERRORLEVEL% EQU 0 (
    echo.
    echo Applying migrations...
    python manage.py migrate
)
pause
