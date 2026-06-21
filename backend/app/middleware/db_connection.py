"""
Đóng kết nối DB cũ ở đầu/cuối mỗi request.

Gunicorn worker-class gthread: mỗi thread giữ connection riêng. Khi socket MySQL
bị stale (sau vài giờ, network blip, wait_timeout), pymysql có thể block vô hạn
→ worker thread bị treo → cạn pool → 504 toàn hệ thống.

CONN_MAX_AGE=0 chỉ đóng connection sau request; với gthread cần close_old_connections
ở *đầu* request để thread không tái sử dụng socket hỏng.
"""
from django.db import close_old_connections


class DatabaseConnectionMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        close_old_connections()
        try:
            response = self.get_response(request)
        finally:
            close_old_connections()
        return response
