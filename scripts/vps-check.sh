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
echo "=== Backend health ==="
curl -sf http://127.0.0.1:3001/api/health/ && echo || echo "health check FAILED"

echo ""
echo "=== Backend logs (50 dòng cuối) ==="
$DC logs backend --tail=50

echo ""
echo "=== Nginx logs (20 dòng cuối, lỗi 504) ==="
$DC logs nginx --tail=20 2>/dev/null || true

echo ""
echo "=== 502/504 gần đây (nginx error log) ==="
$DC exec nginx sh -c 'tail -30 /var/log/nginx/error.log 2>/dev/null | grep -E "502|504|upstream" || echo "(không có lỗi upstream gần đây)"'

echo ""
echo "=== Gunicorn workers ==="
$DC exec backend sh -c 'echo "WEB_CONCURRENCY=$WEB_CONCURRENCY GUNICORN_THREADS=$GUNICORN_THREADS"; ps aux | grep "[g]unicorn"'

echo ""
echo "=== RAM / CPU (host) ==="
free -h 2>/dev/null || true
uptime 2>/dev/null || true
