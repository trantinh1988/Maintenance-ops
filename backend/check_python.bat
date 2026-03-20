@echo off
echo ========================================
echo   Kiem tra Python va pip
echo ========================================
echo.

REM Kiểm tra Python
python --version >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Python chua duoc cai dat!
    echo.
    echo Vui long cai dat Python:
    echo 1. Truy cap: https://www.python.org/downloads/
    echo 2. Download Python 3.8 hoac cao hon
    echo 3. Khi cai dat, NHO TICK vao "Add Python to PATH"
    echo 4. Sau khi cai xong, mo lai Command Prompt va chay lai script nay
    echo.
    pause
    exit /b 1
)

echo [OK] Python da duoc cai dat
python --version
echo.

REM Kiểm tra pip
python -m pip --version >nul 2>&1
if errorlevel 1 (
    echo [WARNING] pip chua duoc cai dat hoac khong tim thay
    echo Dang thu cai dat pip...
    python -m ensurepip --upgrade
    if errorlevel 1 (
        echo [ERROR] Khong the cai dat pip tu dong
        echo Vui long cai dat Python lai va dam bao tick "Add Python to PATH"
        pause
        exit /b 1
    )
)

echo [OK] pip da san sang
python -m pip --version
echo.
echo ========================================
echo   San sang cai dat dependencies
echo ========================================
echo.

pause
