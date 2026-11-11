"""
Xác thực: mật khẩu tạm (Quên mật khẩu) và chặn API khi phải đổi mật khẩu.
"""
from django.contrib.auth.backends import BaseBackend
from rest_framework.exceptions import PermissionDenied
from rest_framework_simplejwt.authentication import JWTAuthentication

from app.services.auth_sessions import CLAIM_PWD_CHANGE

# Token mang claim pwd_change chỉ gọi được các API này (đọc hồ sơ, đổi mật khẩu, đăng xuất).
PASSWORD_CHANGE_ALLOWED = (
    '/api/users/me/',
    '/api/users/me/change-password/',
    '/api/auth/logout/',
    '/api/login-history/record-logout/',
)


class PasswordChangeRequired(PermissionDenied):
    default_detail = 'Bạn cần đổi mật khẩu trước khi tiếp tục.'
    default_code = 'password_change_required'


class AppJWTAuthentication(JWTAuthentication):
    """JWT như cũ; thêm: token phải đổi mật khẩu chỉ dùng được PASSWORD_CHANGE_ALLOWED."""

    def authenticate(self, request):
        result = super().authenticate(request)
        if result is None:
            return None
        _user, token = result
        if token.get(CLAIM_PWD_CHANGE) and request.path not in PASSWORD_CHANGE_ALLOWED:
            raise PasswordChangeRequired()
        return result


class TempPasswordBackend(BaseBackend):
    """
    Đăng nhập bằng mật khẩu tạm của «Quên mật khẩu» (đặt sau ModelBackend: mật khẩu thường đúng
    thì không tới đây). Đúng + còn hạn → mật khẩu tạm thành mật khẩu thật, bật bắt đổi mật khẩu.
    """

    def authenticate(self, request, username=None, password=None, **kwargs):
        from app.models import User
        from app.services.password_reset import consume_temp_password

        if not username or not password:
            return None
        try:
            user = User._default_manager.get_by_natural_key(username)
        except User.DoesNotExist:
            return None
        if not user.is_active:
            return None
        if consume_temp_password(user, password):
            return user
        return None

    def get_user(self, user_id):
        from app.models import User
        return User.objects.filter(pk=user_id).first()
