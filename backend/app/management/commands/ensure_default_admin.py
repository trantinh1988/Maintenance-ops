"""
Tạo tài khoản quản trị `admin` khi DB chưa có (chạy mỗi lần backend khởi động).

Tài khoản đã tồn tại thì KHÔNG đụng tới: trước đây lệnh này đặt lại mật khẩu về
DEFAULT_ADMIN_PASSWORD (Admin123) và bật lại tài khoản sau mỗi lần restart, nên
mật khẩu đổi trên giao diện bị ghi đè và máy chủ luôn mở admin/Admin123.

Quên mật khẩu admin: chạy tay
    python manage.py ensure_default_admin --reset-password
(lấy mật khẩu từ DEFAULT_ADMIN_PASSWORD, nhớ đổi ngay sau khi đăng nhập).
"""
from django.core.management.base import BaseCommand
from django.contrib.auth import get_user_model

from app.constants import UserRole, Status
from app.config import AppConfig

User = get_user_model()

DEFAULT_USERNAME = 'admin'
DEFAULT_EMAIL = 'admin@example.com'
DEFAULT_FULL_NAME = 'Administrator'


class Command(BaseCommand):
    help = 'Tạo tài khoản admin nếu chưa có; --reset-password để khôi phục mật khẩu'

    def add_arguments(self, parser):
        parser.add_argument(
            '--reset-password',
            action='store_true',
            help='Đặt lại mật khẩu admin về DEFAULT_ADMIN_PASSWORD và bật lại tài khoản',
        )

    def handle(self, *args, **options):
        password = AppConfig.DEFAULT_ADMIN_PASSWORD
        user = User.objects.filter(username=DEFAULT_USERNAME).first()

        if user is None:
            if not password:
                self.stdout.write(self.style.WARNING(
                    'Chưa có tài khoản admin và DEFAULT_ADMIN_PASSWORD trống: bỏ qua'
                ))
                return
            user = User(
                username=DEFAULT_USERNAME,
                email=DEFAULT_EMAIL,
                full_name=DEFAULT_FULL_NAME,
                role=UserRole.ADMIN,
                status=Status.ACTIVE,
            )
            user.set_password(password)
            user.save()
            self.stdout.write(self.style.SUCCESS(
                f'Created default admin user "{DEFAULT_USERNAME}" (password from DEFAULT_ADMIN_PASSWORD) — đổi mật khẩu ngay'
            ))
            return

        if not options['reset_password']:
            self.stdout.write(f'Admin user "{DEFAULT_USERNAME}" already exists — giữ nguyên')
            return

        if not password:
            self.stderr.write('DEFAULT_ADMIN_PASSWORD trống: không đặt lại được mật khẩu')
            return
        user.role = UserRole.ADMIN
        user.status = Status.ACTIVE
        user.set_password(password)
        user.save()
        self.stdout.write(self.style.SUCCESS(
            f'Đã đặt lại mật khẩu "{DEFAULT_USERNAME}" về DEFAULT_ADMIN_PASSWORD — đổi mật khẩu ngay sau khi đăng nhập'
        ))
