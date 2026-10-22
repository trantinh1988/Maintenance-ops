@echo off
echo Fixing migration 0035...
echo.
echo Step 1: Fake migration 0035 (table already exists)
docker-compose exec backend python manage.py migrate app 0035 --fake
echo.
echo Step 2: Apply remaining migrations
docker-compose exec backend python manage.py migrate
echo.
echo Migration fixed!
pause
