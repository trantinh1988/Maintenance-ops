"""
Khởi tạo quản trị viên lần đầu từ trang Đăng nhập (người dùng chốt 2026-11-25).

Khi DB chưa có tài khoản vai trò admin nào (máy mới, không đặt DEFAULT_ADMIN_PASSWORD),
trang Đăng nhập hiện màn «Khởi tạo quản trị»: tên đăng nhập, họ tên, mật khẩu + **mã khởi tạo**.

- Mã khởi tạo = HMAC(SECRET_KEY, SETUP_SALT) → 12 ký tự base32. Không lưu ở đâu: migrator
  (`ensure_default_admin`) in mã ra log, xem lại bằng `python manage.py first_setup_code`.
  Chỉ người vào được máy chủ mới có mã → người lạ mở trang trước không chiếm được admin.
- SECRET_KEY còn là giá trị mẫu / quá ngắn → mã đoán được → khóa màn khởi tạo (`blocked_reason`).
- Đã có ≥ 1 tài khoản admin (kể cả đang ngừng) → màn này đóng vĩnh viễn; API trả 409.
- Hai request cùng lúc: khóa MySQL GET_LOCK, kiểm lại trong khóa.
"""
import base64
import hashlib
import hmac
import logging
import re
from contextlib import contextmanager

from django.conf import settings
from django.db import connection, transaction

logger = logging.getLogger(__name__)

SETUP_SALT = b'maintenance-ops:first-admin-setup:v1'
LOCK_NAME = 'mo_first_admin_setup'
MIN_SECRET_LENGTH = 32
WEAK_SECRETS = {
    'your-secret-key-change-in-production',
    'change-me-to-a-long-random-string',
}
USERNAME_RE = re.compile(r'^[A-Za-z0-9_.@-]{3,100}$')


class SetupError(Exception):
    def __init__(self, message, code='invalid', field=None, status=400):
        super().__init__(message)
        self.code = code
        self.field = field
        self.status = status


def secret_problem():
    """Lý do không mở màn khởi tạo vì SECRET_KEY yếu (mã suy từ khóa đó sẽ đoán được), hoặc ''."""
    key = str(settings.SECRET_KEY or '')
    if key in WEAK_SECRETS or key.lower().startswith('change-me') or len(key) < MIN_SECRET_LENGTH:
        return (f'SECRET_KEY đang là giá trị mẫu hoặc ngắn hơn {MIN_SECRET_LENGTH} ký tự. '
                'Đặt SECRET_KEY ngẫu nhiên trong .env rồi chạy lại: docker compose up -d')
    return ''


def setup_code():
    digest = hmac.new(str(settings.SECRET_KEY).encode(), SETUP_SALT, hashlib.sha256).digest()
    raw = base64.b32encode(digest).decode().rstrip('=')[:12]
    return '-'.join(raw[i:i + 4] for i in range(0, 12, 4))


def _normalize_code(value):
    return re.sub(r'[^A-Z0-9]', '', str(value or '').upper())


def code_matches(value):
    return hmac.compare_digest(_normalize_code(value), _normalize_code(setup_code()))


def has_admin():
    from app.constants import UserRole
    from app.models import User
    return User.objects.filter(role=UserRole.ADMIN).exists()


def needs_setup():
    try:
        return not has_admin()
    except Exception:  # bảng chưa có (migrator chưa chạy xong)
        logger.exception('first_setup: không đọc được bảng users')
        return False


def status():
    needed = needs_setup()
    return {'needed': needed, 'blocked_reason': secret_problem() if needed else ''}


@contextmanager
def _setup_lock():
    if connection.vendor != 'mysql':
        yield
        return
    with connection.cursor() as cursor:
        cursor.execute('SELECT GET_LOCK(%s, 10)', [LOCK_NAME])
        got = cursor.fetchone()[0]
    if got != 1:
        raise SetupError('Hệ thống đang khởi tạo, thử lại sau ít giây.', code='busy', status=409)
    try:
        yield
    finally:
        with connection.cursor() as cursor:
            cursor.execute('SELECT RELEASE_LOCK(%s)', [LOCK_NAME])


def create_first_admin(*, code, username, full_name, password):
    """Tạo tài khoản admin đầu tiên. Lỗi → SetupError (thông điệp tiếng Việt, `field` = ô sai)."""
    from app.constants import Status, UserRole
    from app.models import User
    from app.services.password_reset import strength_errors

    problem = secret_problem()
    if problem:
        raise SetupError(problem, code='weak_secret', status=403)
    if not code_matches(code):
        raise SetupError('Mã khởi tạo không đúng. Xem: docker compose logs migrator', code='bad_code', field='code')

    username = str(username or '').strip()
    full_name = str(full_name or '').strip() or 'Quản trị viên'
    password = str(password or '')
    if not USERNAME_RE.match(username):
        raise SetupError('Tên đăng nhập 3–100 ký tự: chữ không dấu, số, dấu . _ - @',
                         code='bad_username', field='username')
    errors = strength_errors(password)
    if errors:
        raise SetupError('Mật khẩu cần: ' + ', '.join(errors), code='weak_password', field='password')

    with _setup_lock():
        with transaction.atomic():
            if has_admin():
                raise SetupError('Hệ thống đã có quản trị viên. Hãy đăng nhập.', code='already_setup', status=409)
            if User.objects.filter(username=username).exists():
                raise SetupError('Tên đăng nhập đã tồn tại.', code='username_taken', field='username')
            email = f'{username}@admin.local' if '@' not in username else username
            if User.objects.filter(email=email).exists():
                email = f'admin-{User.objects.count() + 1}@admin.local'
            user = User(
                username=username,
                email=email,
                full_name=full_name[:255],
                role=UserRole.ADMIN,
                status=Status.ACTIVE,
            )
            user.set_password(password)
            user.save()
    logger.warning('first_setup: đã tạo quản trị viên đầu tiên "%s" từ trang Đăng nhập', username)
    return user
