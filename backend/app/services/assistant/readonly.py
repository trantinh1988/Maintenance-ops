"""Lớp chỉ đọc của Trợ lý tra cứu.

Mọi hàm đọc dữ liệu (tools) chạy trong `read_only()`:

1. Router (`AssistantReadOnlyRouter`, khai báo trong settings.DATABASE_ROUTERS) đẩy MỌI truy vấn đọc lẫn
   ghi sang alias `readonly` khi cờ đang bật — kể cả trong service dùng lại của các module khác.
2. Kết nối `readonly` mở phiên `transaction_read_only=1` (và production dùng user MySQL chỉ có SELECT,
   MYSQL_RO_USER), nên MySQL tự từ chối lệnh ghi lọt qua.
3. `execute_wrapper` trên mọi kết nối của luồng chặn trước khi gửi câu lệnh không phải SELECT / SHOW /
   EXPLAIN (raise ReadOnlyViolation) — chặn cả code gọi thẳng `django.db.connection` (bỏ qua router).

Cờ là contextvar: chỉ luồng đang chạy trợ lý bị ảnh hưởng; request khác của ứng dụng ghi bình thường.
Ghi cache (Redis) không thuộc phạm vi này — cache không phải dữ liệu nghiệp vụ.
"""
import contextvars
import re
from contextlib import ExitStack, contextmanager

READONLY_ALIAS = 'readonly'

_active = contextvars.ContextVar('assistant_read_only', default=False)
_blocked = contextvars.ContextVar('assistant_blocked_writes', default=None)

_READ_SQL = re.compile(r'^\s*(?:\(\s*)*(?:SELECT|SHOW|DESCRIBE|DESC|EXPLAIN)\b', re.IGNORECASE)
# Savepoint do transaction.atomic() sinh ra: không đổi dữ liệu, để code dùng atomic() vẫn đọc được.
_TXN_SQL = re.compile(r'^\s*(?:SAVEPOINT|RELEASE\s+SAVEPOINT|ROLLBACK\s+TO\s+SAVEPOINT)\b', re.IGNORECASE)
# Django tự chạy khi mở kết nối MySQL (init_connection_state) — không đổi dữ liệu. Mọi SET khác
# (vd. transaction_read_only=0) vẫn bị chặn.
_SESSION_INIT_SQL = re.compile(
    r'^\s*SET\s+(?:SESSION\s+TRANSACTION\s+ISOLATION\s+LEVEL\s+(?:READ\s+COMMITTED|READ\s+UNCOMMITTED|'
    r'REPEATABLE\s+READ|SERIALIZABLE)|SQL_AUTO_IS_NULL\s*=\s*0)\s*$',
    re.IGNORECASE,
)
# SELECT nhưng khóa dòng / ghi file.
_UNSAFE_SELECT = re.compile(
    r'\bFOR\s+UPDATE\b|\bFOR\s+SHARE\b|\bLOCK\s+IN\s+SHARE\s+MODE\b|\bINTO\s+(?:OUT|DUMP)FILE\b',
    re.IGNORECASE,
)


class ReadOnlyViolation(Exception):
    """Câu lệnh ghi bị chặn trong lớp chỉ đọc."""


def is_read_statement(sql):
    text = str(sql or '')
    if _TXN_SQL.match(text):
        return True
    parts = [part for part in text.split(';') if part.strip()]
    if parts and all(_SESSION_INIT_SQL.match(part) for part in parts):
        return True
    # Một câu lệnh duy nhất: "SELECT 1; DROP TABLE …" bị chặn (tham số luôn truyền riêng, câu SQL của ORM không có ';').
    if len(parts) != 1:
        return False
    return bool(_READ_SQL.match(text)) and not _UNSAFE_SELECT.search(text)


def is_active():
    return _active.get()


def _guard(execute, sql, params, many, context):
    if not is_read_statement(sql):
        counter = _blocked.get()
        if counter is not None:
            counter.append(str(sql or '')[:80])
        raise ReadOnlyViolation(f'Trợ lý chỉ đọc dữ liệu: đã chặn câu lệnh "{str(sql or "")[:40]}…"')
    return execute(sql, params, many, context)


@contextmanager
def read_only(blocked=None):
    """Chạy khối lệnh ở chế độ chỉ đọc. `blocked` (list) nhận đầu các câu lệnh ghi đã bị chặn."""
    from django.db import connections

    token = _active.set(True)
    blocked_token = _blocked.set(blocked if blocked is not None else [])
    stack = ExitStack()
    try:
        for alias in connections:
            stack.enter_context(connections[alias].execute_wrapper(_guard))
        yield
    finally:
        stack.close()
        _blocked.reset(blocked_token)
        _active.reset(token)


class AssistantReadOnlyRouter:
    """Khi `read_only()` đang bật: đọc và ghi đều đi qua kết nối chỉ đọc. Ngoài ra không can thiệp."""

    def db_for_read(self, model, **hints):
        return READONLY_ALIAS if _active.get() else None

    def db_for_write(self, model, **hints):
        return READONLY_ALIAS if _active.get() else None

    def allow_relation(self, obj1, obj2, **hints):
        dbs = {getattr(obj1._state, 'db', None), getattr(obj2._state, 'db', None)}
        if dbs <= {'default', READONLY_ALIAS, None}:
            return True
        return None

    def allow_migrate(self, db, app_label, model_name=None, **hints):
        return False if db == READONLY_ALIAS else None
