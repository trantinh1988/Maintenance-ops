#!/usr/bin/env sh
# Cài Node.js 18 LTS trên Ubuntu/Debian VPS (Nodesource).
set -e

if command -v node >/dev/null 2>&1; then
  NODE_MAJOR="$(node -p "process.versions.node.split('.')[0]")"
  if [ "$NODE_MAJOR" -ge 18 ] 2>/dev/null; then
    echo "Node.js đã có: $(node -v)"
    exit 0
  fi
fi

if [ "$(id -u)" -ne 0 ]; then
  echo "Chạy với quyền root: sudo bash scripts/install-node-vps.sh"
  exit 1
fi

apt-get update
apt-get install -y ca-certificates curl gnupg
curl -fsSL https://deb.nodesource.com/setup_18.x | bash -
apt-get install -y nodejs

echo "Đã cài: node $(node -v), npm $(npm -v)"
