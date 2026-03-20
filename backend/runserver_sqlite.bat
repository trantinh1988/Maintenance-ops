@echo off
echo Backend (SQLite) - Port 8000
set USE_SQLITE=true
python manage.py runserver 0.0.0.0:8000
pause
