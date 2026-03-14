@echo off
echo ========================================
echo   Khởi động Backend Server (Docker)
echo ========================================
echo.

REM Kiểm tra Docker
docker --version >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Docker chua duoc cai dat!
    echo.
    echo Vui long:
    echo 1. Cai Docker Desktop: https://www.docker.com/products/docker-desktop/
    echo 2. Khoi dong Docker Desktop
    echo 3. Chay lai script nay
    echo.
    pause
    exit /b 1
)

echo [OK] Docker da duoc cai dat
echo.

REM Chuyển đến thư mục gốc
cd /d "%~dp0"

echo Dang khoi dong backend server...
echo.
echo Luu y: Lan dau tien se mat nhieu thoi gian de tai images
echo.

REM Chạy chỉ backend service
docker-compose up backend

pause
