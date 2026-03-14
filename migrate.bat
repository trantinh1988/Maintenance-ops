@echo off
echo Running Django migrations (inside Docker backend container)...
echo Make sure Docker is running and services are up: docker-compose up -d
echo.
docker-compose exec backend python manage.py migrate
if %ERRORLEVEL% NEQ 0 (
  echo.
  echo ERROR: Migration failed. Check:
  echo 1. Docker is running.
  echo 2. Run: docker-compose up -d
  echo 3. Wait for MySQL to be healthy, then run this script again.
  pause
  exit /b 1
)
echo.
echo Migrations completed.
pause
