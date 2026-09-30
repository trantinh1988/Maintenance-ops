#!/bin/bash
# Chạy một lần khi data directory MySQL được khởi tạo (volume mới).
# User ứng dụng chỉ có quyền trên database ứng dụng — không có quyền global, không dùng root.
set -euo pipefail

APP_USER="${MYSQL_USER:-maintenance_user}"
APP_PASSWORD="${MYSQL_PASSWORD:?MYSQL_PASSWORD is required}"
APP_DB="${MYSQL_DATABASE:-maintenance_ops}"

sql_escape() {
  printf '%s' "$1" | sed "s/'/''/g"
}

USER_SQL="$(sql_escape "$APP_USER")"
PASS_SQL="$(sql_escape "$APP_PASSWORD")"
DB_SQL="$(printf '%s' "$APP_DB" | sed 's/`//g')"

mysql --protocol=socket -uroot -p"${MYSQL_ROOT_PASSWORD}" <<SQL
CREATE USER IF NOT EXISTS '${USER_SQL}'@'%' IDENTIFIED BY '${PASS_SQL}';
ALTER USER '${USER_SQL}'@'%' IDENTIFIED BY '${PASS_SQL}';
REVOKE ALL PRIVILEGES, GRANT OPTION FROM '${USER_SQL}'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE,
      CREATE, DROP, INDEX, ALTER, REFERENCES,
      CREATE TEMPORARY TABLES, LOCK TABLES, EXECUTE,
      CREATE VIEW, SHOW VIEW,
      CREATE ROUTINE, ALTER ROUTINE, TRIGGER, EVENT
  ON \`${DB_SQL}\`.* TO '${USER_SQL}'@'%';
FLUSH PRIVILEGES;
SQL

echo "App user ${APP_USER} granted only on ${APP_DB}"
