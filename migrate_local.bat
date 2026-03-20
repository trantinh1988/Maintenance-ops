@echo off
REM Chay migrate tren may host khi MySQL chay trong Docker (port 3307).
REM Buoc 1: Khoi dong MySQL container: docker-compose up -d mysql
REM Buoc 2: Chay file nay tu thu muc Maintenance-ops

echo Running Django migrations (on host, MySQL in Docker port 3307)...
echo Ensure MySQL container is up: docker-compose up -d mysql
echo.

set MYSQL_HOST=localhost
set MYSQL_PORT=3307
set MYSQL_DATABASE=maintenance_ops
set MYSQL_USER=root
set MYSQL_ROOT_PASSWORD=root123

cd /d "%~dp0backend"
python manage.py migrate
if %ERRORLEVEL% NEQ 0 (
  echo.
  echo ERROR: Could not connect to MySQL. Check:
  echo 1. Docker is running.
  echo 2. Start MySQL: docker-compose up -d mysql
  echo 3. Wait ~30 seconds for MySQL to be ready, then run this script again.
  pause
  exit /b 1
)
echo.
echo Migrations completed.
pause
