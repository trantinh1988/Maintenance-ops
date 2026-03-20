@echo off
echo ========================================
echo   SETUP BACKEND - Maintenance Ops
echo ========================================
echo.

REM Chuyển đến thư mục backend
cd /d "%~dp0"

echo Dang kiem tra moi truong...
echo.

REM Kiểm tra Python
python --version >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Python chua duoc cai dat!
    echo.
    echo ========================================
    echo   HUONG DAN CAI DAT PYTHON
    echo ========================================
    echo.
    echo 1. Truy cap: https://www.python.org/downloads/
    echo 2. Download Python 3.8 hoac cao hon
    echo 3. Khi cai dat, NHO TICK vao "Add Python to PATH"
    echo 4. Sau khi cai xong, mo lai Command Prompt va chay lai script nay
    echo.
    echo Hoac ban co the su dung Docker (khong can cai Python):
    echo    Chay: start-dev.bat (tu thu muc goc)
    echo.
    echo Xem chi tiet: HUONG_DAN_CAI_DAT_PYTHON.md
    echo.
    pause
    exit /b 1
)

echo [OK] Python: 
python --version
echo.

REM Kiểm tra pip
python -m pip --version >nul 2>&1
if errorlevel 1 (
    echo [WARNING] pip chua duoc cai dat
    echo Dang thu cai dat pip...
    python -m ensurepip --upgrade
    if errorlevel 1 (
        echo [ERROR] Khong the cai dat pip
        pause
        exit /b 1
    )
)

echo [OK] pip:
python -m pip --version
echo.

echo ========================================
echo   CAI DAT DEPENDENCIES
echo ========================================
echo.

REM Upgrade pip
echo Dang nang cap pip...
python -m pip install --upgrade pip --quiet
echo [OK] pip da duoc nang cap
echo.

REM Cài đặt dependencies
echo Dang cai dat dependencies tu requirements.txt...
echo (Co the mat mot chut thoi gian...)
echo.

python -m pip install -r requirements.txt

if errorlevel 1 (
    echo.
    echo [ERROR] Co loi khi cai dat dependencies
    echo.
    echo Thu cac cach sau:
    echo 1. Chay lai: python -m pip install -r requirements.txt
    echo 2. Hoac su dung Docker: start-dev.bat (tu thu muc goc)
    echo.
    pause
    exit /b 1
)

echo.
echo [SUCCESS] Cai dat thanh cong!
echo.

echo ========================================
echo   BUOC TIEP THEO
echo ========================================
echo.
echo Ban co the:
echo.
echo 1. Chay migrations (SQLite):
echo    migrate_sqlite.bat
echo.
echo 2. Khoi dong server (SQLite):
echo    runserver_sqlite.bat
echo.
echo 3. Hoac su dung Docker (khuyen nghi):
echo    start-dev.bat (tu thu muc goc)
echo.
pause
