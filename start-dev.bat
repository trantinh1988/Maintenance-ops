@echo off
echo Starting Maintenance Ops Development Environment...
echo.
echo Starting Docker Compose services...
docker-compose up -d
echo.
echo Services started. Access:
echo - Frontend: http://localhost:3000
echo - Backend API: http://localhost:8000/api/
echo - Django Admin: http://localhost:8000/admin/
echo.
echo To view logs: docker-compose logs -f
echo To stop: docker-compose down
pause
