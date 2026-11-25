"""
Tài khoản quản trị khi DB chưa có admin (chạy trong service migrator mỗi lần `docker compose up`).

- Đã có ≥ 1 tài khoản vai trò admin → KHÔNG đụng tới (trước đây lệnh này đặt lại mật khẩu về
  Admin123 sau mỗi lần restart, nên máy chủ luôn mở admin/Admin123).
- Chưa có admin + DEFAULT_ADMIN_PASSWORD có giá trị → tạo `admin` với mật khẩu đó và BẮT ĐỔI
  mật khẩu ở lần đăng nhập đầu (giá trị trong .env không phải mật khẩu dùng lâu dài).
- Chưa có admin + DEFAULT_ADMIN_PASSWORD trống (mặc định) → không tạo; in **mã khởi tạo** để
  người quản trị tự đặt tài khoản ở trang Đăng nhập (services/first_setup.py).

Quên mật khẩu admin: chạy tay
    python manage.py ensure_default_admin --reset-password [--username <tên>]
(lấy mật khẩu từ DEFAULT_ADMIN_PASSWORD, bắt đổi ở lần đăng nhập tới).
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
    help = 'Tạo tài khoản admin nếu chưa có (hoặc in mã khởi tạo); --reset-password để khôi phục mật khẩu'

    def add_arguments(self, parser):
        parser.add_argument(
            '--reset-password',
            action='store_true',
            help='Đặt lại mật khẩu về DEFAULT_ADMIN_PASSWORD, bật lại tài khoản, bắt đổi mật khẩu',
        )
        parser.add_argument(
            '--username',
            default='',
            help='Tài khoản cần đặt lại (mặc định: admin, không có thì admin tạo sớm nhất)',
        )

    def handle(self, *args, **options):
        from app.services import first_setup
        from app.services.password_reset import require_change

        password = AppConfig.DEFAULT_ADMIN_PASSWORD

        if options['reset_password']:
            self._reset(password, options['username'], require_change)
            return

        if first_setup.has_admin():
            self.stdout.write('Đã có tài khoản quản trị — giữ nguyên')
            return

        if password:
            if User.objects.filter(username=DEFAULT_USERNAME).exists():
                self.stderr.write(f'Tài khoản "{DEFAULT_USERNAME}" đã có nhưng không phải admin — không tự nâng quyền')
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
            require_change(user)
            self.stdout.write(self.style.SUCCESS(
                f'Đã tạo tài khoản "{DEFAULT_USERNAME}" (mật khẩu = DEFAULT_ADMIN_PASSWORD) — '
                'phải đổi mật khẩu ở lần đăng nhập đầu'
            ))
            return

        self._print_setup_code(first_setup)

    def _print_setup_code(self, first_setup):
        problem = first_setup.secret_problem()
        line = '=' * 64
        self.stdout.write(line)
        self.stdout.write('CHƯA CÓ QUẢN TRỊ VIÊN.')
        if problem:
            self.stdout.write(self.style.ERROR(problem))
            self.stdout.write('(Hoặc đặt DEFAULT_ADMIN_PASSWORD trong .env để tạo tài khoản "admin".)')
        else:
            self.stdout.write('Mở trang Đăng nhập → «Khởi tạo quản trị» và nhập mã:')
            self.stdout.write(self.style.SUCCESS(f'    MÃ KHỞI TẠO: {first_setup.setup_code()}'))
            self.stdout.write('Xem lại mã: docker compose run --rm migrator python manage.py first_setup_code')
        self.stdout.write(line)

    def _reset(self, password, username, require_change):
        if not password:
            self.stderr.write('DEFAULT_ADMIN_PASSWORD trống: không đặt lại được mật khẩu')
            return
        if username:
            user = User.objects.filter(username=username).first()
        else:
            user = (User.objects.filter(username=DEFAULT_USERNAME).first()
                    or User.objects.filter(role=UserRole.ADMIN).order_by('id').first())
        if user is None:
            self.stderr.write('Không tìm thấy tài khoản để đặt lại (dùng --username)')
            return
        user.role = UserRole.ADMIN
        user.status = Status.ACTIVE
        user.set_password(password)
        user.save()
        require_change(user)
        self.stdout.write(self.style.SUCCESS(
            f'Đã đặt lại mật khẩu "{user.username}" về DEFAULT_ADMIN_PASSWORD — phải đổi ở lần đăng nhập tới'
        ))
