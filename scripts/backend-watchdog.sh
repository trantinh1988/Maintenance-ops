#!/bin/sh
# Watchdog: probe qua nginx (cùng đường user). Tránh restart loop khi backend đang boot.
set -u

LIGHT_PROBE_URL="${WATCHDOG_LIGHT_PROBE_URL:-http://nginx/api/health/}"
DEEP_PROBE_URL="${WATCHDOG_DEEP_PROBE_URL:-http://nginx/api/health/deep/}"
BACKEND_CONTAINER="${WATCHDOG_BACKEND_CONTAINER:-maintenance_ops_backend}"
CHECK_INTERVAL="${WATCHDOG_INTERVAL_SEC:-30}"
FAIL_THRESHOLD="${WATCHDOG_FAIL_THRESHOLD:-3}"
CURL_TIMEOUT="${WATCHDOG_CURL_TIMEOUT_SEC:-15}"
# Sau restart: chờ backend healthy (migrate + gunicorn ~90s)
POST_RESTART_WAIT_SEC="${WATCHDOG_POST_RESTART_WAIT_SEC:-120}"
MAX_RESTARTS_PER_HOUR="${WATCHDOG_MAX_RESTARTS_PER_HOUR:-4}"
DEEP_EVERY_N="${WATCHDOG_DEEP_EVERY_N:-6}"

if ! command -v curl >/dev/null 2>&1; then
  echo "[watchdog] installing curl..."
  apk add --no-cache curl >/dev/null 2>&1 || {
    echo "[watchdog] ERROR: curl not found"
    exit 1
  }
fi

fail_count=0
check_cycle=0
restarts_in_hour=0
hour_started=$(date +%s)

log() { echo "[watchdog] $(date -Iseconds) $*"; }

probe_url() {
  url="$1"
  timeout="${2:-$CURL_TIMEOUT}"
  body=$(curl -sS -w "\n__HTTP__%{http_code}" --max-time "$timeout" "$url" 2>&1) || {
    log "curl error url=$url err=$body"
    return 1
  }
  code=$(echo "$body" | tail -1 | sed 's/__HTTP__//')
  if [ "$code" = "200" ]; then
    return 0
  fi
  log "probe fail url=$url http=$code body=$(echo "$body" | head -1)"
  return 1
}

wait_for_backend_ready() {
  log "waiting up to ${POST_RESTART_WAIT_SEC}s for $BACKEND_CONTAINER ..."
  elapsed=0
  while [ "$elapsed" -lt "$POST_RESTART_WAIT_SEC" ]; do
    status=$(docker inspect --format='{{.State.Health.Status}}' "$BACKEND_CONTAINER" 2>/dev/null || echo "unknown")
    if [ "$status" = "healthy" ]; then
      log "backend docker health=healthy — extra grace 15s"
      sleep 15
      if probe_url "$LIGHT_PROBE_URL" 10; then
        log "light probe OK after restart"
        return 0
      fi
    fi
    sleep 5
    elapsed=$((elapsed + 5))
  done
  log "backend not ready after ${POST_RESTART_WAIT_SEC}s (last status=$status)"
  return 1
}

can_restart() {
  now=$(date +%s)
  if [ $((now - hour_started)) -gt 3600 ]; then
    restarts_in_hour=0
    hour_started=$now
  fi
  if [ "$restarts_in_hour" -ge "$MAX_RESTARTS_PER_HOUR" ]; then
    log "max restarts/hour ($MAX_RESTARTS_PER_HOUR) reached — skip restart, wait 10 min"
    sleep 600
    restarts_in_hour=0
    hour_started=$(date +%s)
    return 1
  fi
  return 0
}

do_restart() {
  if ! can_restart; then
    return 1
  fi
  log "restarting $BACKEND_CONTAINER ..."
  if docker restart "$BACKEND_CONTAINER"; then
    restarts_in_hour=$((restarts_in_hour + 1))
    fail_count=0
    wait_for_backend_ready || true
  else
    log "docker restart failed"
  fi
}

log "light=$LIGHT_PROBE_URL deep=$DEEP_PROBE_URL container=$BACKEND_CONTAINER"

while true; do
  check_cycle=$((check_cycle + 1))
  ok=0

  if probe_url "$LIGHT_PROBE_URL"; then
    ok=1
    # Deep probe định kỳ (không flood concurrent — 6 sync worker không chịu nổi 8 request)
    if [ $((check_cycle % DEEP_EVERY_N)) -eq 0 ]; then
      if ! probe_url "$DEEP_PROBE_URL" 20; then
        ok=0
        log "deep probe failed (cycle $check_cycle)"
      fi
    fi
  fi

  if [ "$ok" -eq 1 ]; then
    if [ "$fail_count" -gt 0 ]; then
      log "backend recovered"
    fi
    fail_count=0
  else
    fail_count=$((fail_count + 1))
    log "probe failed ($fail_count/$FAIL_THRESHOLD)"
    if [ "$fail_count" -ge "$FAIL_THRESHOLD" ]; then
      do_restart
    fi
  fi

  sleep "$CHECK_INTERVAL"
done
