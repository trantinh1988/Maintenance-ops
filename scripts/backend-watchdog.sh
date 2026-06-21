#!/bin/sh
# Watchdog: probe qua nginx (cùng đường user) + flood concurrent để phát hiện worker pool cạn.
set -u

# Qua docker nginx — KHÔNG gọi thẳng backend:8000 (bỏ qua lớp proxy user đi qua)
PROBE_URL="${WATCHDOG_PROBE_URL:-http://nginx/api/health/deep/}"
BACKEND_CONTAINER="${WATCHDOG_BACKEND_CONTAINER:-maintenance_ops_backend}"
CHECK_INTERVAL="${WATCHDOG_INTERVAL_SEC:-20}"
FAIL_THRESHOLD="${WATCHDOG_FAIL_THRESHOLD:-2}"
RESTART_COOLDOWN="${WATCHDOG_RESTART_COOLDOWN_SEC:-60}"
CURL_TIMEOUT="${WATCHDOG_CURL_TIMEOUT_SEC:-12}"
CONCURRENT="${WATCHDOG_CONCURRENT_PROBES:-8}"

if ! command -v curl >/dev/null 2>&1; then
  echo "[watchdog] installing curl..."
  apk add --no-cache curl >/dev/null 2>&1 || {
    echo "[watchdog] ERROR: curl not found"
    exit 1
  }
fi

fail_count=0
echo "[watchdog] probe=$PROBE_URL concurrent=$CONCURRENT container=$BACKEND_CONTAINER"

run_probe() {
  curl -sf --max-time "$CURL_TIMEOUT" "$PROBE_URL" >/dev/null 2>&1
}

check_backend() {
  if ! run_probe; then
    return 1
  fi

  fails=0
  i=0
  while [ "$i" -lt "$CONCURRENT" ]; do
    curl -sf --max-time "$CURL_TIMEOUT" "$PROBE_URL" >/dev/null 2>&1 &
    i=$((i + 1))
  done

  for job in $(jobs -p); do
    if ! wait "$job"; then
      fails=$((fails + 1))
    fi
  done

  # Hơn nửa request fail → worker pool cạn hoặc nginx/backend treo
  if [ "$fails" -gt $((CONCURRENT / 2)) ]; then
    echo "[watchdog] concurrent probe failed: $fails/$CONCURRENT"
    return 1
  fi
  return 0
}

while true; do
  if check_backend; then
    if [ "$fail_count" -gt 0 ]; then
      echo "[watchdog] backend recovered"
    fi
    fail_count=0
  else
    fail_count=$((fail_count + 1))
    echo "[watchdog] probe failed ($fail_count/$FAIL_THRESHOLD)"
    if [ "$fail_count" -ge "$FAIL_THRESHOLD" ]; then
      echo "[watchdog] restarting $BACKEND_CONTAINER ..."
      if command -v docker >/dev/null 2>&1; then
        docker restart "$BACKEND_CONTAINER" || echo "[watchdog] docker restart failed"
      else
        echo "[watchdog] ERROR: docker CLI not available"
      fi
      fail_count=0
      sleep "$RESTART_COOLDOWN"
    fi
  fi
  sleep "$CHECK_INTERVAL"
done
