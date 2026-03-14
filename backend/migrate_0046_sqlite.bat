@echo off
REM Chạy migration 0046 (operating_year) bằng SQLite khi MySQL không chạy
REM Dùng khi: MySQL chưa bật hoặc muốn test migrate trên SQLite
set USE_SQLITE=true
python manage.py migrate app 0046
echo.
if %ERRORLEVEL% EQU 0 (
  echo Migration 0046 da chay xong (SQLite).
) else (
  echo Loi. Kiem tra lai.
)
pause
