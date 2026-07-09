#!/usr/bin/env sh
# Wrapper: tự dùng docker compose v2 hoặc docker-compose v1.
# Nếu có .env với COMPOSE_FILE thì compose tự merge (vd. docker-compose.vps.yml).
set -e
cd "$(dirname "$0")/.."

if docker compose version >/dev/null 2>&1; then
  exec docker compose "$@"
fi
if command -v docker-compose >/dev/null 2>&1; then
  exec docker-compose "$@"
fi

echo "Không tìm thấy docker compose. Cài Docker Compose plugin hoặc docker-compose."
exit 1
