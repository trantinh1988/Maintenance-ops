"""
MySQL backend: thử lại kết nối khi MySQL chưa sẵn sàng hoặc socket bị đứt.

Chỉ retry các lỗi mạng/tạm thời (2003, 2006, 2013, ...).
Access denied (1045) và unknown database (1049) fail ngay, không nuốt lỗi phân quyền.
"""
import logging
import os
import time

from django.db.backends.mysql.base import DatabaseWrapper as MySQLDatabaseWrapper

logger = logging.getLogger('app.db')

# Can't connect, server gone away, lost connection, too many connections.
_TRANSIENT_ERRNOS = frozenset({
    1040,
    2002,
    2003,
    2006,
    2013,
    2055,
})

# Sai mật khẩu / thiếu quyền / sai tên DB — retry không giúp gì.
_PERMANENT_ERRNOS = frozenset({
    1044,
    1045,
    1049,
})


def mysql_error_code(exc):
    args = getattr(exc, 'args', ())
    if args and isinstance(args[0], int):
        return args[0]
    return None


def is_transient_connect_error(exc):
    code = mysql_error_code(exc)
    if code in _PERMANENT_ERRNOS:
        return False
    if code in _TRANSIENT_ERRNOS:
        return True
    if code is not None:
        return False
    return type(exc).__name__ in ('OperationalError', 'InterfaceError', 'TimeoutError')


class DatabaseWrapper(MySQLDatabaseWrapper):
    def get_new_connection(self, conn_params):
        attempts = max(1, int(os.getenv('MYSQL_CONNECT_RETRIES', '5')))
        base_delay = float(os.getenv('MYSQL_CONNECT_RETRY_DELAY', '0.4'))
        last_exc = None
        for attempt in range(1, attempts + 1):
            try:
                return super().get_new_connection(conn_params)
            except Exception as exc:
                last_exc = exc
                if attempt >= attempts or not is_transient_connect_error(exc):
                    raise
                delay = min(base_delay * (2 ** (attempt - 1)), 5.0)
                logger.warning(
                    'MySQL connect failed (attempt %s/%s, errno=%s). Retrying in %.1fs.',
                    attempt,
                    attempts,
                    mysql_error_code(exc),
                    delay,
                )
                time.sleep(delay)
        raise last_exc
