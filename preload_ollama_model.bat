@echo off
echo ========================================
echo Preload Ollama Model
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
echo Preloading phi3:mini model...
echo This will load the model into memory for faster responses.
echo.

docker exec maintenance_ops_ollama ollama run phi3:mini "Hello, this is a test to preload the model."

if errorlevel 1 (
    echo.
    echo ERROR: Failed to preload model!
    pause
    exit /b 1
)

echo.
echo ========================================
echo Model preloaded successfully!
echo ========================================
echo.
echo The model is now loaded in memory.
echo AI Chat should respond faster now.
echo.
pause
