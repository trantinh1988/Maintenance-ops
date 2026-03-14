@echo off
echo ========================================
echo Pre-Deploy Fix Script
echo ========================================
echo.

echo [Step 1/3] Checking if backend container is running...
docker ps | findstr maintenance_ops_backend >nul
if errorlevel 1 (
    echo ERROR: Backend container is not running!
    echo Please start it first: docker-compose up -d backend
    pause
    exit /b 1
)
echo OK: Backend container is running
echo.

echo [Step 2/3] Restoring backend views.py from running container...
docker cp maintenance_ops_backend:/app/app/views.py backend/app/views.py
if errorlevel 1 (
    echo ERROR: Failed to restore views.py
    pause
    exit /b 1
)
echo OK: views.py restored
echo.

echo [Step 3/3] Verifying Python syntax...
cd backend
python -m py_compile app/views.py 2>nul
if errorlevel 1 (
    echo ERROR: views.py still has syntax errors!
    echo Please check the file manually.
    cd ..
    pause
    exit /b 1
)
cd ..
echo OK: No syntax errors
echo.

echo ========================================
echo SUCCESS: All pre-deploy checks passed!
echo ========================================
echo.
echo You can now deploy safely:
echo   docker-compose down
echo   docker-compose build --no-cache frontend nginx
echo   docker-compose up -d
echo.
pause
