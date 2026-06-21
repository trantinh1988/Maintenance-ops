#!/bin/sh
# Chạy khi UI treo / 504 — so sánh backend trực tiếp vs qua nginx vs domain public.
set -u

cd "$(dirname "$0")/.." 2>/dev/null || cd /var/www/baotri.giabaosecurity.vn

DC="docker compose"
if ! docker compose version >/dev/null 2>&1; then
  DC="docker-compose"
fi

echo "=== $(date -Iseconds) DIAGNOSE FREEZE ==="

probe() {
  label="$1"
  url="$2"
  timeout="${3:-10}"
  printf "%-28s " "$label"
  out=$(curl -sS -w " HTTP:%{http_code} TIME:%{time_total}s" --max-time "$timeout" "$url" 2>&1) || out="CURL_FAIL: $out"
  echo "$out"
}

echo ""
echo "--- API probes ---"
probe "backend direct"      "http://127.0.0.1:8000/api/health/deep/" 12
probe "nginx docker :3001"  "http://127.0.0.1:3001/api/health/deep/" 12
probe "public HTTPS"        "https://baotri.giabaosecurity.vn/api/health/deep/" 15

echo ""
echo "--- Containers ---"
$DC ps

echo ""
echo "--- Gunicorn processes ---"
$DC exec backend sh -c 'ps aux 2>/dev/null | grep "[g]unicorn" || echo "(no ps)"'

echo ""
echo "--- MySQL processlist (top 15) ---"
$DC exec mysql mysql -uroot -proot123 -e "SHOW FULL PROCESSLIST;" 2>/dev/null | head -20

echo ""
echo "--- Watchdog logs ---"
$DC logs backend-watchdog --tail=15 2>/dev/null

echo ""
echo "--- Nginx docker error (504/502) ---"
$DC exec nginx sh -c 'tail -20 /var/log/nginx/error.log 2>/dev/null | grep -E "504|502|upstream|timeout" || echo "(none)"'

echo ""
echo "--- Host nginx error (if exists) ---"
tail -20 /var/log/nginx/error.log 2>/dev/null | grep -E "504|502|upstream|timeout" || echo "(no host nginx log or no errors)"

echo ""
echo "--- RAM ---"
free -h 2>/dev/null || true

echo ""
echo "=== Kết luận nhanh ==="
echo "• backend OK + :3001 FAIL  → lỗi nginx container"
echo "• :3001 OK + public FAIL    → lỗi nginx HOST (443) hoặc SSL/firewall"
echo "• backend FAIL              → Gunicorn/MySQL treo — watchdog sẽ restart"
echo "• MySQL nhiều Sleep/Query lâu → lock hoặc connection leak"
