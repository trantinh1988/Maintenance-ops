@echo off
echo ========================================
echo DEPLOYMENT SCRIPT
echo ========================================
echo.
echo WARNING: This will restart all containers!
echo.
set /p confirm="Are you sure you want to continue? (yes/no): "
if not "%confirm%"=="yes" (
    echo Deployment cancelled.
    pause
    exit /b 0
)
echo.

echo [1/5] Stopping containers...
docker-compose down
echo.

echo [2/5] Building frontend (with new fixes)...
docker-compose build --no-cache frontend
if errorlevel 1 (
    echo ERROR: Frontend build failed!
    pause
    exit /b 1
)
echo.

echo [3/5] Building nginx (with new config)...
docker-compose build nginx
if errorlevel 1 (
    echo ERROR: Nginx build failed!
    pause
    exit /b 1
)
echo.

echo [4/5] Starting all services...
docker-compose up -d
if errorlevel 1 (
    echo ERROR: Failed to start services!
    pause
    exit /b 1
)
echo.

echo [5/5] Waiting for services to be healthy...
timeout /t 10 /nobreak >nul
echo.

echo Checking container status...
docker-compose ps
echo.

echo ========================================
echo DEPLOYMENT COMPLETE
echo ========================================
echo.
echo Next steps:
echo 1. Check logs: docker-compose logs -f
echo 2. Test website: https://maintenance-ops.dlez.cloud
echo 3. Verify all features work
echo.
pause
