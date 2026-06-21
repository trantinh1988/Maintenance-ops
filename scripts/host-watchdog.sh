#!/bin/sh
# Chạy trên VPS HOST (cron mỗi 2 phút) — probe URL public qua nginx ngoài Docker.
# Watchdog trong Docker chỉ thấy backend nội bộ; host-watchdog bắt lỗi 504 từ domain.
set -u

cd "$(dirname "$0")/.." 2>/dev/null || cd /var/www/baotri.giabaosecurity.vn

PUBLIC_URL="${HOST_WATCHDOG_URL:-https://baotri.giabaosecurity.vn/api/health/deep/}"
LOCAL_URL="${HOST_WATCHDOG_LOCAL_URL:-http://127.0.0.1:3001/api/health/deep/}"
CURL_TIMEOUT="${HOST_WATCHDOG_TIMEOUT_SEC:-15}"
LOG_TAG="[host-watchdog]"

log() { echo "$(date -Iseconds) $LOG_TAG $*"; }

public_ok=0
local_ok=0

if curl -sf --max-time "$CURL_TIMEOUT" "$PUBLIC_URL" >/dev/null 2>&1; then
  public_ok=1
fi

if curl -sf --max-time "$CURL_TIMEOUT" "$LOCAL_URL" >/dev/null 2>&1; then
  local_ok=1
fi

if [ "$public_ok" -eq 1 ] && [ "$local_ok" -eq 1 ]; then
  exit 0
fi

log "FAIL public=$public_ok local=$local_ok — restarting backend"

if docker compose version >/dev/null 2>&1; then
  DC="docker compose"
elif docker-compose version >/dev/null 2>&1; then
  DC="docker-compose"
else
  log "ERROR: docker compose not found"
  exit 1
fi

$DC restart backend
sleep 30

if curl -sf --max-time "$CURL_TIMEOUT" "$LOCAL_URL" >/dev/null 2>&1; then
  log "backend recovered after restart"
  exit 0
fi

log "backend still failing — restarting full stack"
$DC restart nginx backend frontend
exit 1
