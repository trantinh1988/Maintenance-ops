@echo off
REM Chay migrate voi SQLite (khi MySQL khong chay)
REM Database: backend\db.sqlite3
set USE_SQLITE=true
python manage.py migrate
echo.
echo Xong. Database SQLite: db.sqlite3
pause
