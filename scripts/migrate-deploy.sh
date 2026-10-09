#!/usr/bin/env sh
# Chạy trên VPS sau git pull — đồng bộ DB với code mới.
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

COMPOSE="$ROOT/scripts/compose.sh"

echo "=== Maintenance Ops: sync migrations ==="
$COMPOSE exec -T backend python manage.py sync_migrations
echo "=== Bổ sung ngày công các đợt bảo trì còn thiếu ==="
$COMPOSE exec -T backend python manage.py restore_maintenance_daily_staffing --quiet
echo "=== Done ==="
