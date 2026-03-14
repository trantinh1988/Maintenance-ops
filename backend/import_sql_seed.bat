@echo off
REM Script to import SQL seed file into database
REM Usage: import_sql_seed.bat [sql_file]
REM WARNING: This will overwrite existing data!

setlocal

REM Set default input file
set SQL_FILE=seed_data.sql

REM Parse argument
if "%1" neq "" set SQL_FILE=%1

if not exist "%SQL_FILE%" (
    echo ERROR: SQL file not found: %SQL_FILE%
    exit /b 1
)

echo ========================================
echo Import SQL Seed Data
echo ========================================
echo SQL file: %SQL_FILE%
echo.
echo WARNING: This will overwrite existing data!
echo Press Ctrl+C to cancel, or
pause

REM Check if running in Docker
docker ps --filter "name=maintenance_ops_mysql" --format "{{.Names}}" | findstr /C:"maintenance_ops_mysql" >nul
if %errorlevel% equ 0 (
    echo [Docker] Importing into MySQL container...
    docker exec -i maintenance_ops_mysql mysql -u root -proot123 maintenance_ops < "%SQL_FILE%"
    if %errorlevel% equ 0 (
        echo.
        echo ========================================
        echo Import completed successfully!
        echo ========================================
    ) else (
        echo.
        echo ========================================
        echo Import failed!
        echo ========================================
        exit /b 1
    )
) else (
    echo [Local] Importing into local MySQL...
    
    REM Check if MySQL client is available
    mysql --version >nul 2>&1
    if %errorlevel% neq 0 (
        echo ERROR: MySQL client is not installed or not in PATH
        echo Please install MySQL client or use Docker
        exit /b 1
    )
    
    REM Import SQL file
    mysql -h localhost -P 3307 -u root -proot123 maintenance_ops < "%SQL_FILE%"
    if %errorlevel% equ 0 (
        echo.
        echo ========================================
        echo Import completed successfully!
        echo ========================================
    ) else (
        echo.
        echo ========================================
        echo Import failed!
        echo ========================================
        exit /b 1
    )
)

endlocal
