#!/bin/sh
# Tự restart backend khi /api/health/ không phản hồi (worker Gunicorn bị treo).
# Chạy trong container backend-watchdog (docker-compose) hoặc cron trên VPS host.
set -u

HEALTH_URL="${WATCHDOG_HEALTH_URL:-http://backend:8000/api/health/}"
BACKEND_CONTAINER="${WATCHDOG_BACKEND_CONTAINER:-maintenance_ops_backend}"
CHECK_INTERVAL="${WATCHDOG_INTERVAL_SEC:-30}"
FAIL_THRESHOLD="${WATCHDOG_FAIL_THRESHOLD:-3}"
RESTART_COOLDOWN="${WATCHDOG_RESTART_COOLDOWN_SEC:-90}"
CURL_TIMEOUT="${WATCHDOG_CURL_TIMEOUT_SEC:-8}"

if ! command -v curl >/dev/null 2>&1; then
  echo "[watchdog] installing curl..."
  apk add --no-cache curl >/dev/null 2>&1 || {
    echo "[watchdog] ERROR: curl not found and apk install failed"
    exit 1
  }
fi

fail_count=0
echo "[watchdog] monitoring $HEALTH_URL (container=$BACKEND_CONTAINER)"

while true; do
  if curl -sf --max-time "$CURL_TIMEOUT" "$HEALTH_URL" >/dev/null 2>&1; then
    if [ "$fail_count" -gt 0 ]; then
      echo "[watchdog] backend recovered"
    fi
    fail_count=0
  else
    fail_count=$((fail_count + 1))
    echo "[watchdog] health check failed ($fail_count/$FAIL_THRESHOLD)"
    if [ "$fail_count" -ge "$FAIL_THRESHOLD" ]; then
      echo "[watchdog] restarting $BACKEND_CONTAINER ..."
      if command -v docker >/dev/null 2>&1; then
        docker restart "$BACKEND_CONTAINER" || echo "[watchdog] docker restart failed"
      else
        echo "[watchdog] ERROR: docker CLI not available — chỉ chạy trên host hoặc container có docker.sock"
      fi
      fail_count=0
      sleep "$RESTART_COOLDOWN"
    fi
  fi
  sleep "$CHECK_INTERVAL"
done
