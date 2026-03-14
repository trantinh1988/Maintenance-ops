@echo off
echo ========================================
echo Checking and applying migrations...
echo ========================================
echo.

set DJANGO_SETTINGS_MODULE=maintenance_ops.settings

echo [1/3] Checking migration status...
python manage.py showmigrations app

echo.
echo [2/3] Creating new migrations (if any)...
python manage.py makemigrations

echo.
echo [3/3] Applying migrations...
python manage.py migrate --noinput

echo.
echo ========================================
echo Migration check completed!
echo ========================================
pause
