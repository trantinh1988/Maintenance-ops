# Fix Docker BuildKit "parent snapshot does not exist" / extraction snapshot error
# Chạy khi build báo: failed to prepare extraction snapshot ... parent snapshot ... does not exist
# Cách dùng: .\docker-build-fix.ps1   hoặc   .\docker-build-fix.ps1 -BuildAll

param(
    [switch]$BuildAll  # Build cả backend + frontend (--no-cache). Mặc định chỉ prune cache.
)

Write-Host "Clearing Docker build cache (builder prune -af)..." -ForegroundColor Cyan
docker builder prune -af
if ($LASTEXITCODE -ne 0) {
    Write-Host "Prune failed." -ForegroundColor Red
    exit 1
}

if ($BuildAll) {
    Write-Host "Building all images with --no-cache..." -ForegroundColor Cyan
    docker compose build --no-cache
} else {
    Write-Host "Done. Run: docker compose build --no-cache backend   (or frontend) when needed." -ForegroundColor Green
}
