@echo off
REM ============================================
REM Deploy with Public Domains
REM ============================================
echo.
echo ========================================
echo Deploy Public Domains
echo ========================================
echo.
echo Domains:
echo  1. baotri.giabaosecurity.vn
echo  2. maintenance-ops.dlez.cloud
echo.
echo ========================================
echo.

REM Check docker is running
docker ps >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] Docker is not running!
    echo Please start Docker Desktop first.
    pause
    exit /b 1
)

echo [1/4] Stopping containers...
docker-compose down
if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] Failed to stop containers
    pause
    exit /b 1
)
echo [OK] Containers stopped
echo.

echo [2/4] Rebuilding frontend and nginx with new domains...
docker-compose build --no-cache frontend nginx
if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] Build failed
    pause
    exit /b 1
)
echo [OK] Build completed
echo.

echo [3/4] Starting all containers...
docker-compose up -d
if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] Failed to start containers
    pause
    exit /b 1
)
echo [OK] Containers started
echo.

echo [4/4] Waiting for services to be ready...
timeout /t 5 /nobreak >nul

echo.
echo ========================================
echo Checking container status...
echo ========================================
docker-compose ps
echo.

echo ========================================
echo Deployment Complete!
echo ========================================
echo.
echo Next steps:
echo.
echo 1. Config DNS Records:
echo    - baotri.giabaosecurity.vn -^> [Your VM IP]
echo    - maintenance-ops.dlez.cloud -^> [Your VM IP]
echo.
echo 2. Test local access:
echo    http://localhost:3001
echo.
echo 3. After DNS propagation, test:
echo    http://baotri.giabaosecurity.vn
echo    http://maintenance-ops.dlez.cloud
echo.
echo 4. Setup SSL (recommended):
echo    See SETUP_PUBLIC_DOMAINS.md for full guide
echo.
echo ========================================
echo.

pause
