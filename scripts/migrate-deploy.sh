#!/usr/bin/env sh
# Chạy trên VPS sau git pull — đồng bộ DB với code mới.
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

compose() {
  sh "$ROOT/scripts/compose.sh" "$@"
}

echo "=== Maintenance Ops: migrate (service migrator) ==="
# Chỉ migrator chạy migrate; backend / worker không tự migrate nên không có hai tiến trình cùng lúc.
compose run --rm migrator
echo "=== Bổ sung ngày công các đợt bảo trì còn thiếu ==="
compose exec -T backend python manage.py restore_maintenance_daily_staffing --quiet
echo "=== Done ==="
