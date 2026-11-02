#!/bin/bash
# User CHỈ ĐỌC cho Trợ lý tra cứu (backend: MYSQL_RO_USER / MYSQL_RO_PASSWORD).
# Chạy một lần khi data directory MySQL được khởi tạo (volume mới). Máy chủ đang chạy: chạy tay
# đoạn SQL bên dưới bằng root (xem README, mục Trợ lý tra cứu).
# Không đặt MYSQL_RO_USER thì bỏ qua — trợ lý vẫn chạy bằng user của app với phiên transaction_read_only.
set -euo pipefail

RO_USER="${MYSQL_RO_USER:-}"
RO_PASSWORD="${MYSQL_RO_PASSWORD:-}"
APP_DB="${MYSQL_DATABASE:-maintenance_ops}"

if [ -z "$RO_USER" ] || [ -z "$RO_PASSWORD" ]; then
  echo "MYSQL_RO_USER / MYSQL_RO_PASSWORD not set — skip assistant read-only user"
  exit 0
fi

sql_escape() {
  printf '%s' "$1" | sed "s/'/''/g"
}

USER_SQL="$(sql_escape "$RO_USER")"
PASS_SQL="$(sql_escape "$RO_PASSWORD")"
DB_SQL="$(printf '%s' "$APP_DB" | sed 's/`//g')"

mysql --protocol=socket -uroot -p"${MYSQL_ROOT_PASSWORD}" <<SQL
CREATE USER IF NOT EXISTS '${USER_SQL}'@'%' IDENTIFIED BY '${PASS_SQL}';
ALTER USER '${USER_SQL}'@'%' IDENTIFIED BY '${PASS_SQL}';
REVOKE ALL PRIVILEGES, GRANT OPTION FROM '${USER_SQL}'@'%';
GRANT SELECT, SHOW VIEW ON \`${DB_SQL}\`.* TO '${USER_SQL}'@'%';
FLUSH PRIVILEGES;
SQL

echo "Read-only user ${RO_USER} granted SELECT on ${APP_DB}"
