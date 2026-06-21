#!/bin/sh
# Kiểm tra trạng thái stack trên VPS (Docker Compose V2: "docker compose", không phải "docker-compose")
set -e
cd "$(dirname "$0")/.." 2>/dev/null || cd /var/www/baotri.giabaosecurity.vn

DC="docker compose"
if ! docker compose version >/dev/null 2>&1; then
  echo "ERROR: Cần Docker Compose V2 (lệnh: docker compose)"
  echo "Thử: apt install docker-compose-plugin"
  exit 1
fi

echo "=== Container status ==="
$DC ps

echo ""
echo "=== Frontend + Backend health ==="
curl -sf -o /dev/null -w "index via nginx: HTTP %{http_code}\n" http://127.0.0.1:3001/ || echo "index via nginx: FAILED"
curl -sf -o /dev/null -w "index direct frontend: HTTP %{http_code}\n" http://127.0.0.1:3000/ || echo "index direct: FAILED"
curl -sf http://127.0.0.1:3001/api/health/ && echo || echo "health check FAILED"

echo ""
echo "=== Backend logs (50 dòng cuối) ==="
$DC logs backend --tail=50

echo ""
echo "=== Nginx logs (20 dòng cuối, lỗi 504) ==="
$DC logs nginx --tail=20 2>/dev/null || true

echo ""
echo "=== Watchdog logs (20 dòng cuối) ==="
$DC logs backend-watchdog --tail=20 2>/dev/null || echo "(chưa có service backend-watchdog — chạy docker compose up -d backend-watchdog)"

echo ""
echo "=== 502/504 gần đây (nginx error log) ==="
$DC exec nginx sh -c 'tail -30 /var/log/nginx/error.log 2>/dev/null | grep -E "502|504|upstream" || echo "(không có lỗi upstream gần đây)"'

echo ""
echo "=== Gunicorn workers ==="
$DC exec backend sh -c '
  echo "WEB_CONCURRENCY=$WEB_CONCURRENCY GUNICORN_THREADS=$GUNICORN_THREADS"
  if command -v ps >/dev/null 2>&1; then
    ps aux | grep "[g]unicorn"
  else
    count=0
    for p in /proc/[0-9]*; do
      if tr "\0" " " < "$p/cmdline" 2>/dev/null | grep -q gunicorn; then
        count=$((count + 1))
        tr "\0" " " < "$p/cmdline" 2>/dev/null
        echo
      fi
    done
    echo "gunicorn processes: $count (mong đợi: WEB_CONCURRENCY + 1 master = $((${WEB_CONCURRENCY:-4} + 1)))"
  fi
'

echo ""
echo "=== RAM / CPU (host) ==="
free -h 2>/dev/null || true
uptime 2>/dev/null || true
