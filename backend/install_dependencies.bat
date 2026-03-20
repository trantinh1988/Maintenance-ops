@echo off
echo ========================================
echo   Cai dat Python Dependencies
echo ========================================
echo.

REM Kiểm tra Python trước
call check_python.bat
if errorlevel 1 (
    exit /b 1
)

echo.
echo Dang cai dat dependencies tu requirements.txt...
echo.

REM Upgrade pip trước
python -m pip install --upgrade pip

REM Cài đặt dependencies
python -m pip install -r requirements.txt

if errorlevel 1 (
    echo.
    echo [ERROR] Co loi khi cai dat dependencies
    echo.
    echo Thu cac cach sau:
    echo 1. Chay lai: python -m pip install -r requirements.txt
    echo 2. Hoac cai tung package: python -m pip install Django==6.0.1
    echo 3. Hoac su dung Docker (khuyen nghi): start-dev.bat
    echo.
    pause
    exit /b 1
)

echo.
echo [SUCCESS] Cai dat thanh cong!
echo.
echo Ban co the:
echo 1. Chay migrations: migrate_sqlite.bat
echo 2. Khoi dong server: runserver_sqlite.bat
echo.
pause
