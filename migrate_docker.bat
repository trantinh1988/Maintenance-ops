@echo off
echo Running migrations in Docker container...
docker exec -it maintenance_ops_backend python manage.py makemigrations
docker exec -it maintenance_ops_backend python manage.py migrate
echo Migration completed!
pause
