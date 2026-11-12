#!/usr/bin/env sh
# Deploy trên VPS khi Docker Hub timeout — backend qua volume, frontend build trên host.
#
# Thiết lập lần đầu:
#   cp .env.vps.example .env
#   sudo bash scripts/install-node-vps.sh
#   bash scripts/deploy-vps.sh
#
# Các lần sau:
#   git pull origin main && bash scripts/deploy-vps.sh
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

compose() {
  sh "$ROOT/scripts/compose.sh" "$@"
}

if [ ! -f .env ] && [ -f .env.vps.example ]; then
  echo "Chưa có .env — dùng COMPOSE_FILE tạm (docker-compose.vps.yml)"
  export COMPOSE_FILE=docker-compose.yml:docker-compose.vps.yml
fi

echo "=== 1/5 Build frontend trên host ==="
bash "$ROOT/scripts/build-frontend-host.sh"

echo "=== 2/5 Khởi động stack (VPS mode nếu có .env) ==="
# --no-build: không build image mới (tránh pull Docker Hub)
compose up -d --no-build

echo "=== 3/5 Recreate frontend (mount dist mới) ==="
compose up -d --no-build --force-recreate frontend
compose restart backend nginx 2>/dev/null || true

echo "=== 4/5 Sync migrations ==="
if compose ps --status running backend 2>/dev/null | grep -q backend; then
  compose exec -T backend python manage.py sync_migrations
  echo "=== 5/5 Bổ sung ngày công các đợt bảo trì còn thiếu ==="
  compose exec -T backend python manage.py restore_maintenance_daily_staffing --quiet
else
  echo "Backend chưa chạy — bỏ qua sync_migrations. Kiểm tra: compose ps"
fi

echo "=== Dọn rác Docker sau deploy (build cache > 72 giờ, image lơ lửng) ==="
docker builder prune -af --filter "until=72h" >/dev/null 2>&1 || true
docker image prune -f >/dev/null 2>&1 || true

echo ""
echo "=== Deploy VPS hoàn tất ==="
compose ps
echo ""
echo "Hard refresh trình duyệt (Ctrl+F5) để thấy UI mới."
