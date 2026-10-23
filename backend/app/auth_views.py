"""
Custom Authentication Views
"""
from rest_framework_simplejwt.views import TokenObtainPairView
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer
from rest_framework.response import Response
from rest_framework import status
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.exceptions import APIException, AuthenticationFailed
import logging
from django.core.cache import cache
from django.db.utils import InterfaceError, OperationalError
from django.utils import timezone
from .serializers import UserSerializer

logger = logging.getLogger(__name__)

# Sai mật khẩu LOCK_AFTER lần liên tiếp → khóa tên đăng nhập LOCK_SECONDS.
# Chặn dò mật khẩu từ nhiều IP; giới hạn theo IP đã có ở throttle 'login'.
LOCK_AFTER = 5
LOCK_SECONDS = 15 * 60


def _fail_key(username):
    return f'auth:login_fail:{(username or "").strip().casefold()}'


def login_locked(username):
    try:
        return (cache.get(_fail_key(username)) or 0) >= LOCK_AFTER
    except Exception:
        return False


def record_login_failure(username):
    key = _fail_key(username)
    try:
        if not cache.add(key, 1, LOCK_SECONDS):
            cache.incr(key)
    except Exception:
        logger.debug('login failure counter unavailable', exc_info=True)


def clear_login_failures(username):
    try:
        cache.delete(_fail_key(username))
    except Exception:
        pass


class CustomTokenObtainPairSerializer(TokenObtainPairSerializer):
    # Cùng một câu cho sai mật khẩu, tài khoản ngừng, nghỉ việc: không lộ tài khoản nào tồn tại.
    default_error_messages = {
        'no_active_account': 'Tài khoản đăng nhập không hợp lệ',
    }


class CustomTokenObtainPairView(TokenObtainPairView):
    """
    Custom login view that returns token + user info
    """
    serializer_class = CustomTokenObtainPairSerializer
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'login'

    def post(self, request, *args, **kwargs):
        username = str(request.data.get('username') or '')
        if login_locked(username):
            return Response(
                {
                    'detail': 'Đăng nhập sai quá nhiều lần. Tài khoản tạm khóa 15 phút, vui lòng thử lại sau.',
                    'code': 'login_locked',
                },
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )
        try:
            response = super().post(request, *args, **kwargs)
        except AuthenticationFailed:
            record_login_failure(username)
            return Response(
                {'detail': 'Tài khoản đăng nhập không hợp lệ', 'code': 'invalid_credentials'},
                status=status.HTTP_401_UNAUTHORIZED
            )
        except (OperationalError, InterfaceError):
            logger.exception('Login database connection error')
            return Response(
                {
                    'detail': 'Hệ thống tạm thời không kết nối được cơ sở dữ liệu. Vui lòng thử lại sau.',
                    'code': 'database_unavailable',
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        except APIException:
            raise
        except Exception:
            logger.exception('Login error')
            return Response(
                {
                    'detail': 'Đăng nhập thất bại. Vui lòng thử lại sau.',
                    'code': 'login_failed',
                },
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

        if response.status_code != 200:
            if response.status_code == 401:
                record_login_failure(username)
            return response

        clear_login_failures(username)
        try:
            self._after_login(request, response)
        except Exception:
            logger.exception('Post-login bookkeeping failed (non-critical)')
        return response

    def _after_login(self, request, response):
        from rest_framework_simplejwt.tokens import AccessToken
        from .models import User

        access_token = response.data.get('access')
        if not access_token:
            return
        user = User.objects.get(id=AccessToken(access_token).get('user_id'))
        user.last_login = timezone.now()
        user.save(update_fields=['last_login'])
        response.data['user'] = UserSerializer(user).data

        ip_address = self.get_client_ip(request)
        try:
            from .models import LoginHistory, LOGIN_HISTORY_MAX_ROWS
            LoginHistory.objects.create(
                user=user,
                ip_address=ip_address,
                user_agent=request.META.get('HTTP_USER_AGENT', ''),
            )
            if LoginHistory.objects.count() > LOGIN_HISTORY_MAX_ROWS:
                LoginHistory.prune_to_max_rows()
        except Exception as exc:
            logger.warning(f'Error recording login history (non-critical): {exc}')

        try:
            from app.services.admin_activity import record_user_login
            record_user_login(user)
        except Exception as exc:
            logger.warning(f'Error recording admin activity login (non-critical): {exc}')

        try:
            from app.models import ActivityLog
            ActivityLog.log(
                action='login',
                module='auth',
                object_name=user.full_name or user.username,
                object_id=user.pk,
                description=f'Đăng nhập hệ thống từ IP {ip_address or "không rõ"}',
                user=user,
                ip_address=ip_address,
            )
        except Exception as exc:
            logger.warning(f'ActivityLog login error (non-critical): {exc}')

    def get_client_ip(self, request):
        """Get client IP address from request"""
        x_forwarded_for = request.META.get('HTTP_X_FORWARDED_FOR')
        if x_forwarded_for:
            ip = x_forwarded_for.split(',')[0]
        else:
            ip = request.META.get('REMOTE_ADDR')
        return ip
