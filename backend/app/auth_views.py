"""
Custom Authentication Views
"""
from rest_framework_simplejwt.views import TokenObtainPairView
from rest_framework_simplejwt.serializers import TokenObtainSerializer
from rest_framework.response import Response
from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView
from rest_framework.exceptions import APIException, AuthenticationFailed
import logging
from django.core.cache import cache
from django.db.utils import InterfaceError, OperationalError
from django.utils import timezone
from .serializers import UserSerializer

logger = logging.getLogger(__name__)

# Khóa khi sai mật khẩu (2026-11-28; trước đây khóa theo TÊN → ai biết tên `admin` nhập sai 5 lần là khóa được
# admin 15 phút, lặp lại được):
# - cùng tên + cùng IP sai LOCK_AFTER lần → khóa cặp đó LOCK_SECONDS (người dùng thật ở IP khác vẫn đăng nhập được);
# - cùng tên sai LOCK_TOTAL_AFTER lần từ mọi IP trong LOCK_SECONDS → khóa tên đó (chặn dò mật khẩu phân tán).
# Giới hạn theo IP còn có throttle 'login'. IP = client_ip (cùng luật NUM_PROXIES của throttle DRF).
LOCK_AFTER = 5
LOCK_TOTAL_AFTER = 30
LOCK_SECONDS = 15 * 60


def client_ip(request):
    """IP khách: phần tử thứ NUM_PROXIES tính từ cuối X-Forwarded-For (như throttle DRF), không có thì REMOTE_ADDR.

    Không lấy phần tử đầu tiên: khách tự gửi X-Forwarded-For thì phần đầu là giá trị họ tự chọn.
    """
    from rest_framework.settings import api_settings

    remote = request.META.get('REMOTE_ADDR') or ''
    forwarded = request.META.get('HTTP_X_FORWARDED_FOR') or ''
    num_proxies = api_settings.NUM_PROXIES
    if num_proxies is not None:
        if num_proxies == 0 or not forwarded:
            return remote
        parts = [part.strip() for part in forwarded.split(',') if part.strip()]
        return parts[-min(num_proxies, len(parts))] if parts else remote
    if forwarded:
        return forwarded.split(',')[0].strip()
    return remote


def _name(username):
    return (username or '').strip().casefold()


def _fail_key(username, ip=''):
    return f'auth:login_fail:{_name(username)}|{ip or "-"}'


def _total_key(username):
    return f'auth:login_fail_total:{_name(username)}'


def login_locked(username, ip=''):
    try:
        pair = cache.get(_fail_key(username, ip)) or 0
        total = cache.get(_total_key(username)) or 0
    except Exception:
        return False
    return pair >= LOCK_AFTER or total >= LOCK_TOTAL_AFTER


def _bump(key):
    if not cache.add(key, 1, LOCK_SECONDS):
        cache.incr(key)


def record_login_failure(username, ip=''):
    try:
        _bump(_fail_key(username, ip))
        _bump(_total_key(username))
    except Exception:
        logger.debug('login failure counter unavailable', exc_info=True)


def clear_login_failures(username, ip=''):
    try:
        cache.delete(_fail_key(username, ip))
    except Exception:
        pass


def _truthy(value):
    return str(value).strip().lower() in ('1', 'true', 'yes', 'on')


class CustomTokenObtainPairSerializer(TokenObtainSerializer):
    """Đăng nhập: cấp token theo «Duy trì đăng nhập» (`remember`) — services/auth_sessions.py."""
    # Cùng một câu cho sai mật khẩu, tài khoản ngừng, nghỉ việc: không lộ tài khoản nào tồn tại.
    default_error_messages = {
        'no_active_account': 'Tài khoản đăng nhập không hợp lệ',
    }

    def validate(self, attrs):
        from app.services.auth_sessions import issue_tokens
        from app.services.password_reset import must_change

        super().validate(attrs)  # authenticate → self.user (ModelBackend, rồi mật khẩu tạm)
        remember = _truthy(self.initial_data.get('remember'))
        need_change = must_change(self.user)
        data = issue_tokens(self.user, remember=remember, must_change=need_change)
        data['remember'] = remember
        data['must_change_password'] = need_change
        return data


class CustomTokenObtainPairView(TokenObtainPairView):
    """
    Custom login view that returns token + user info
    """
    serializer_class = CustomTokenObtainPairSerializer
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'login'

    def post(self, request, *args, **kwargs):
        username = str(request.data.get('username') or '')
        ip = client_ip(request)
        if login_locked(username, ip):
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
            record_login_failure(username, ip)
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
                record_login_failure(username, ip)
            return response

        clear_login_failures(username, ip)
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

        ip_address = client_ip(request)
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
        return client_ip(request)


_client_ip = client_ip


class SessionRefreshView(APIView):
    """
    POST /api/auth/refresh/ {refresh} → {access, refresh}. Giữ thời hạn của phiên
    (Duy trì đăng nhập / không), chặn tài khoản ngừng, mật khẩu đã đổi, token đã thu hồi.
    """
    authentication_classes = []
    permission_classes = [AllowAny]

    def post(self, request):
        from app.services.auth_sessions import SessionExpired, rotate_refresh

        raw = str(request.data.get('refresh') or '')
        if not raw:
            return Response({'detail': 'Thiếu refresh token', 'code': 'token_not_valid'},
                            status=status.HTTP_401_UNAUTHORIZED)
        try:
            return Response(rotate_refresh(raw))
        except SessionExpired as exc:
            return Response({'detail': str(exc) or 'Phiên đăng nhập đã hết hạn', 'code': 'token_not_valid'},
                            status=status.HTTP_401_UNAUTHORIZED)


class LogoutView(APIView):
    """POST /api/auth/logout/ {refresh} — thu hồi refresh token của thiết bị này."""
    authentication_classes = []
    permission_classes = [AllowAny]

    def post(self, request):
        from app.services.auth_sessions import revoke_refresh

        raw = str(request.data.get('refresh') or '')
        if raw:
            revoke_refresh(raw)
        return Response({'detail': 'Đã đăng xuất'})


class ForgotPasswordView(APIView):
    """
    POST /api/auth/forgot-password/ {phone} → {code, sent, detail}. Gửi mật khẩu tạm qua Telegram
    và báo rõ kết quả (đã gửi / chưa liên kết Telegram / không tìm thấy…) — services/password_reset.py.
    Luôn 200 (trừ số sai định dạng), giao diện đọc `code` / `sent`.
    """
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'password_reset'

    def post(self, request):
        from app.services.password_reset import normalize_phone, request_reset, result_message

        phone = str(request.data.get('phone') or '')
        if not normalize_phone(phone):
            return Response({'detail': 'Số điện thoại không hợp lệ.', 'code': 'invalid_phone'},
                            status=status.HTTP_400_BAD_REQUEST)
        try:
            code, user = request_reset(phone, _client_ip(request))
        except Exception:
            logger.exception('Quên mật khẩu lỗi')
            code, user = 'send_failed', None
        return Response({'code': code, 'sent': code == 'sent', 'detail': result_message(code, user)})


class FirstSetupView(APIView):
    """
    Khởi tạo quản trị viên lần đầu (services/first_setup.py).
    GET  /api/auth/setup/ → {needed, blocked_reason} — trang Đăng nhập hỏi có cần hiện màn khởi tạo không.
    POST /api/auth/setup/ {code, username, full_name, password} → tạo admin đầu tiên; chỉ khi chưa có admin.
    """
    authentication_classes = []
    permission_classes = [AllowAny]

    def get_throttles(self):
        if self.request.method == 'POST':
            self.throttle_scope = 'first_setup'
            return [ScopedRateThrottle()]
        return []

    def get(self, request):
        from app.services.first_setup import status as setup_status
        return Response(setup_status())

    def post(self, request):
        from app.services.first_setup import SetupError, create_first_admin

        data = request.data
        try:
            user = create_first_admin(
                code=data.get('code'),
                username=data.get('username'),
                full_name=data.get('full_name'),
                password=data.get('password'),
            )
        except SetupError as exc:
            return Response({'detail': str(exc), 'code': exc.code, 'field': exc.field}, status=exc.status)
        return Response({'detail': 'Đã tạo quản trị viên.', 'username': user.username},
                        status=status.HTTP_201_CREATED)
