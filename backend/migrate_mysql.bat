@echo off
echo Running migrations with MySQL settings...
set DJANGO_SETTINGS_MODULE=maintenance_ops.settings
python manage.py makemigrations
python manage.py migrate
pause
