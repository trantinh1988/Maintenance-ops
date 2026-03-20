@echo off
REM Script to export database to SQL seed file
REM Usage: export_sql_seed.bat [output_file] [--include-structure] [--no-data]

setlocal enabledelayedexpansion

REM Set default output file
set "OUTPUT_FILE=seed_data.sql"
set "INCLUDE_STRUCTURE="
set "NO_DATA="

REM Parse arguments
if not "%~1"=="" set "OUTPUT_FILE=%~1"
if "%~2"=="--include-structure" set "INCLUDE_STRUCTURE=--include-structure"
if "%~2"=="--no-data" set "NO_DATA=--no-data"
if "%~3"=="--include-structure" set "INCLUDE_STRUCTURE=--include-structure"
if "%~3"=="--no-data" set "NO_DATA=--no-data"

echo ========================================
echo Export SQL Seed Data
echo ========================================
echo Output file: %OUTPUT_FILE%
echo.

REM Check if MySQL container is running
docker ps --filter "name=maintenance_ops_mysql" --format "{{.Names}}" | findstr /C:"maintenance_ops_mysql" >nul
if %errorlevel% equ 0 (
    echo [Docker] Using MySQL container for export...
    echo.
    
    REM Build command based on options
    if "%INCLUDE_STRUCTURE%"=="--include-structure" (
        if "%NO_DATA%"=="--no-data" (
            REM Structure only
            docker exec maintenance_ops_mysql mysqldump -u root -proot123 --single-transaction --routines --triggers --events --default-character-set=utf8mb4 --add-drop-table --no-data maintenance_ops > "%OUTPUT_FILE%" 2>&1
        ) else (
            REM Structure + Data
            docker exec maintenance_ops_mysql mysqldump -u root -proot123 --single-transaction --routines --triggers --events --default-character-set=utf8mb4 --add-drop-table --complete-insert --extended-insert maintenance_ops > "%OUTPUT_FILE%" 2>&1
        )
    ) else (
        if "%NO_DATA%"=="--no-data" (
            echo ERROR: Cannot export data only without structure option
            exit /b 1
        ) else (
            REM Data only (no CREATE TABLE)
            docker exec maintenance_ops_mysql mysqldump -u root -proot123 --single-transaction --routines --triggers --events --default-character-set=utf8mb4 --no-create-info --complete-insert --extended-insert maintenance_ops > "%OUTPUT_FILE%" 2>&1
        )
    )
    
    if %errorlevel% equ 0 (
        if exist "%OUTPUT_FILE%" (
            for %%A in ("%OUTPUT_FILE%") do set FILE_SIZE=%%~zA
            echo.
            echo ========================================
            echo Export completed successfully!
            echo File saved to: %OUTPUT_FILE%
            echo File size: !FILE_SIZE! bytes
            echo ========================================
        ) else (
            echo.
            echo ========================================
            echo ERROR: Output file was not created!
            echo ========================================
            exit /b 1
        )
    ) else (
        echo.
        echo ========================================
        echo Export failed!
        echo Check error messages above.
        echo ========================================
        exit /b 1
    )
) else (
    echo [Local] MySQL container not found, trying Python command...
    echo.
    
    REM Set Django settings
    set "DJANGO_SETTINGS_MODULE=maintenance_ops.settings"
    
    REM Check if Python is available
    python --version >nul 2>&1
    if %errorlevel% neq 0 (
        echo ERROR: Python is not installed or not in PATH
        exit /b 1
    )
    
    REM Run export command
    python manage.py export_sql_seed --output "%OUTPUT_FILE%" %INCLUDE_STRUCTURE% %NO_DATA%
    if %errorlevel% equ 0 (
        echo.
        echo ========================================
        echo Export completed successfully!
        echo File saved to: %OUTPUT_FILE%
        echo ========================================
    ) else (
        echo.
        echo ========================================
        echo Export failed!
        echo ========================================
        exit /b 1
    )
)

endlocal
