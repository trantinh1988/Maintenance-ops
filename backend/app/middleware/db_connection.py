"""
Đóng kết nối DB cũ ở đầu/cuối mỗi request và chặn lỗi driver khỏi client.

Gunicorn: mỗi worker giữ connection riêng. Khi socket MySQL bị stale, request
không được trả 500 kèm message của MySQL. Retry kết nối nằm ở backend
maintenance_ops.db_backends.mysql_retry (get_new_connection).
"""
import logging

from django.db import close_old_connections, connections
from django.db.utils import InterfaceError, OperationalError
from django.http import JsonResponse

logger = logging.getLogger(__name__)


def _close_old_connections():
    # TestCase bọc mỗi test trong atomic; đóng kết nối lúc đó làm hỏng transaction của test.
    if any(conn.in_atomic_block for conn in connections.all()):
        return
    close_old_connections()


class DatabaseConnectionMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        _close_old_connections()
        try:
            response = self.get_response(request)
        except (OperationalError, InterfaceError):
            logger.exception(
                'Database connection lost during %s %s',
                request.method,
                request.path,
            )
            return JsonResponse(
                {
                    'detail': 'Cơ sở dữ liệu tạm thời không khả dụng. Vui lòng thử lại sau.',
                    'code': 'database_unavailable',
                },
                status=503,
            )
        finally:
            _close_old_connections()
        return response
