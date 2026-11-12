#!/usr/bin/env bash
# Dọn rác do deploy trên VPS (chạy trên máy chủ, không chạy trong container).
#
#   bash scripts/vps-cleanup.sh            # chạy thử: chỉ in sẽ dọn gì
#   sudo bash scripts/vps-cleanup.sh --yes # dọn thật
#   sudo bash scripts/vps-cleanup.sh --yes --limit-journal  # + giới hạn journald vĩnh viễn
#
# Dọn:
#   - Docker build cache cũ hơn KEEP_BUILD_HOURS (mặc định 72 giờ)
#   - Image Docker lơ lửng (<none>), không đụng image đang dùng
#   - Log journald, giữ JOURNAL_KEEP (mặc định 200M)
#   - Cache npm (~/.npm). KHÔNG xóa frontend/node_modules (deploy sau cần)
#
# KHÔNG BAO GIỜ tự xóa volume Docker: volume "không dùng" có thể là
# mysql_data của tên project cũ (= database cũ). Script chỉ liệt kê để xem tay.
set -u

KEEP_BUILD_HOURS="${KEEP_BUILD_HOURS:-72}"
JOURNAL_KEEP="${JOURNAL_KEEP:-200M}"
APPLY=0
LIMIT_JOURNAL=0
for arg in "$@"; do
  case "$arg" in
    --yes) APPLY=1 ;;
    --limit-journal) LIMIT_JOURNAL=1 ;;
    -h|--help) sed -n '2,16p' "$0"; exit 0 ;;
    *) echo "Tham số lạ: $arg"; exit 1 ;;
  esac
done

run() {
  if [ "$APPLY" = 1 ]; then
    echo "+ $*"
    "$@" || echo "  (lỗi, bỏ qua)"
  else
    echo "[chạy thử] $*"
  fi
}

echo "=== Trước khi dọn ==="
docker system df 2>/dev/null || echo "Không gọi được docker"
df -h / | tail -1
echo ""

echo "=== 1/4 Docker build cache (giữ ${KEEP_BUILD_HOURS} giờ gần nhất) ==="
run docker builder prune -af --filter "until=${KEEP_BUILD_HOURS}h"

echo "=== 2/4 Image Docker lơ lửng ==="
run docker image prune -f

echo "=== 3/4 Log journald (giữ ${JOURNAL_KEEP}) ==="
if command -v journalctl >/dev/null 2>&1; then
  journalctl --disk-usage 2>/dev/null
  run journalctl --vacuum-size="${JOURNAL_KEEP}"
  if [ "$LIMIT_JOURNAL" = 1 ]; then
    CONF=/etc/systemd/journald.conf.d/maintenance-ops.conf
    if [ "$APPLY" = 1 ]; then
      mkdir -p "$(dirname "$CONF")"
      printf '[Journal]\nSystemMaxUse=%s\n' "$JOURNAL_KEEP" > "$CONF"
      systemctl restart systemd-journald && echo "Đã giới hạn journald: $CONF"
    else
      echo "[chạy thử] ghi $CONF: SystemMaxUse=${JOURNAL_KEEP} + restart systemd-journald"
    fi
  fi
else
  echo "Không có journalctl, bỏ qua"
fi

echo "=== 4/4 Cache npm ==="
if command -v npm >/dev/null 2>&1; then
  du -sh "$(npm config get cache 2>/dev/null)" 2>/dev/null
  run npm cache clean --force
else
  echo "Không có npm, bỏ qua"
fi

echo ""
echo "=== Volume không gắn container nào (KHÔNG tự xóa — xem tay) ==="
DANGLING="$(docker volume ls -qf dangling=true 2>/dev/null)"
if [ -n "$DANGLING" ]; then
  docker system df -v 2>/dev/null | awk '/^VOLUME NAME/{f=1} f&&/^$/{exit} f' | \
    grep -F -f <(echo "$DANGLING") -e "VOLUME NAME" || echo "$DANGLING"
  echo ""
  echo "Volume có chữ mysql = có thể là database cũ: backup / kiểm tra trước khi xóa."
  echo "Xóa từng cái: docker volume rm <tên>"
else
  echo "Không có"
fi

if [ "$APPLY" = 1 ]; then
  echo ""
  echo "=== Sau khi dọn ==="
  docker system df 2>/dev/null
  df -h / | tail -1
else
  echo ""
  echo "Đây là chạy thử. Dọn thật: sudo bash scripts/vps-cleanup.sh --yes"
fi
