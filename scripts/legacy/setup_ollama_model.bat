@echo off
echo ========================================
echo Setup Ollama Model for AI Assistant
echo ========================================
echo.

echo Checking Ollama container...
docker ps | findstr ollama >nul
if errorlevel 1 (
    echo ERROR: Ollama container is not running!
    echo Please start it first: docker-compose up -d ollama
    pause
    exit /b 1
)

echo.
echo Available models:
echo 1. phi3:mini (Recommended - Lightweight, ~2GB RAM)
echo 2. mistral:7b-instruct (Better quality, ~4GB RAM)
echo.
set /p choice="Select model (1 or 2): "

if "%choice%"=="1" (
    set MODEL=phi3:mini
) else if "%choice%"=="2" (
    set MODEL=mistral:7b-instruct
) else (
    echo Invalid choice. Using phi3:mini as default.
    set MODEL=phi3:mini
)

echo.
echo Pulling model: %MODEL%
echo This may take several minutes depending on your internet speed...
echo.

docker exec maintenance_ops_ollama ollama pull %MODEL%

if errorlevel 1 (
    echo.
    echo ERROR: Failed to pull model!
    pause
    exit /b 1
)

echo.
echo Verifying model installation...
docker exec maintenance_ops_ollama ollama list

echo.
echo ========================================
echo Model setup complete!
echo ========================================
echo.
echo IMPORTANT: Update docker-compose.yml or backend/.env to use this model:
echo   OLLAMA_MODEL=%MODEL%
echo.
echo Then restart backend:
echo   docker-compose restart backend
echo.
pause
