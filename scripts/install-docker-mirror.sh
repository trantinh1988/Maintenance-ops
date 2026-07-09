#!/usr/bin/env sh
# Cấu hình Docker daemon: DNS + mirror (giảm lỗi TLS timeout Docker Hub).
# Chạy một lần trên VPS: sudo bash scripts/install-docker-mirror.sh
set -e

if [ "$(id -u)" -ne 0 ]; then
  echo "Chạy với quyền root: sudo bash scripts/install-docker-mirror.sh"
  exit 1
fi

mkdir -p /etc/docker

if [ -f /etc/docker/daemon.json ]; then
  cp /etc/docker/daemon.json "/etc/docker/daemon.json.bak.$(date +%Y%m%d%H%M%S)"
  echo "Đã backup daemon.json cũ."
fi

cat > /etc/docker/daemon.json << 'EOF'
{
  "dns": ["8.8.8.8", "1.1.1.1"],
  "max-concurrent-downloads": 3,
  "registry-mirrors": [
    "https://mirror.gcr.io"
  ],
  "log-driver": "json-file",
  "log-opts": {
    "max-size": "10m",
    "max-file": "3"
  }
}
EOF

echo "Đã ghi /etc/docker/daemon.json"
systemctl restart docker
sleep 2

echo "Kiểm tra Docker:"
docker info 2>/dev/null | grep -A5 "Registry Mirrors" || true
echo ""
echo "Thử pull (có thể vẫn timeout nếu mạng VPS chặn Docker Hub):"
echo "  docker pull nginx:alpine"
echo "Nếu vẫn lỗi, dùng deploy VPS không cần pull: bash scripts/deploy-vps.sh"
