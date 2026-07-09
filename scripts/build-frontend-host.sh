#!/usr/bin/env sh
# Build frontend trên VPS/máy host — không cần image node:18-slim.
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT/frontend"

if ! command -v node >/dev/null 2>&1; then
  echo "Chưa có Node.js. Chạy: bash scripts/install-node-vps.sh"
  exit 1
fi

NODE_MAJOR="$(node -p "process.versions.node.split('.')[0]")"
if [ "$NODE_MAJOR" -lt 18 ] 2>/dev/null; then
  echo "Cần Node.js 18+. Hiện tại: $(node -v). Chạy: bash scripts/install-node-vps.sh"
  exit 1
fi

export CI=true
export NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=2048}"

echo "=== npm install ==="
npm install

echo "=== npm run build ==="
npm run build

mkdir -p dist
echo "OK" > dist/healthcheck.html

echo "=== Frontend build xong: frontend/dist ==="
