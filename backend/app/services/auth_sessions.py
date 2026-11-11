"""
Phiên đăng nhập JWT: «Duy trì đăng nhập», làm mới token, thu hồi.

Thời hạn (người dùng chốt 2026-11-11):
- Không tích «Duy trì đăng nhập»: refresh token sống 8 giờ kể từ lần dùng cuối, tối đa 24 giờ
  kể từ lúc nhập mật khẩu; trình duyệt chỉ giữ phiên trong tab (sessionStorage).
- Có tích: 30 ngày kể từ lần mở app cuối (mỗi lần làm mới token lại tính lại), tối đa 90 ngày
  kể từ lúc nhập mật khẩu. Admin tối đa 7 ngày.
- Access token sống ACCESS_TOKEN_LIFETIME (settings, 60 phút); frontend tự làm mới bằng refresh token.

Claim riêng trong token (refresh → access chép theo):
- `remember`: có tích Duy trì đăng nhập.
- `auth_time`: epoch giây lúc nhập mật khẩu (mốc tối đa).
- `pwd_change`: phải đổi mật khẩu trước khi dùng API khác (xem `authentication.py`).
- `hash_password` (simplejwt CHECK_REVOKE_TOKEN): đổi mật khẩu = mọi token cũ hết hiệu lực,
  kể cả refresh token (kiểm ở `rotate_refresh`).

Thu hồi: đổi / cấp lại mật khẩu (hash_password), tài khoản ngừng / nghỉ việc (is_active),
đăng xuất (blacklist refresh token đó). Token đã xoay vòng bị blacklist; dùng lại trong
REUSE_GRACE_SECONDS vẫn được (hai tab cùng làm mới một lúc).
"""
import logging
from datetime import timedelta

from django.db import DatabaseError
from django.utils import timezone
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.settings import api_settings
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.utils import datetime_from_epoch, get_md5_hash_password

logger = logging.getLogger(__name__)

SESSION_IDLE = timedelta(hours=8)
SESSION_MAX = timedelta(hours=24)
REMEMBER_IDLE = timedelta(days=30)
REMEMBER_MAX = timedelta(days=90)
ADMIN_REMEMBER_MAX = timedelta(days=7)
REUSE_GRACE_SECONDS = 30

CLAIM_REMEMBER = 'remember'
CLAIM_AUTH_TIME = 'auth_time'
CLAIM_PWD_CHANGE = 'pwd_change'


class SessionExpired(Exception):
    """Refresh token không dùng được nữa: phải đăng nhập lại."""


def is_admin(user):
    return getattr(user, 'role', '') == 'admin'


def limits_for(user, remember):
    """(thời gian rảnh tối đa, thời gian tối đa kể từ lúc nhập mật khẩu)."""
    if not remember:
        return SESSION_IDLE, SESSION_MAX
    if is_admin(user):
        return ADMIN_REMEMBER_MAX, ADMIN_REMEMBER_MAX
    return REMEMBER_IDLE, REMEMBER_MAX


def _refresh_exp(user, remember, auth_time, now):
    idle, cap = limits_for(user, remember)
    started = datetime_from_epoch(auth_time)
    return min(now + idle, started + cap)


def _outstanding(token, user):
    """Ghi token vào danh sách để blacklist được về sau (bảng chưa migrate = bỏ qua)."""
    try:
        from rest_framework_simplejwt.token_blacklist.models import OutstandingToken
        OutstandingToken.objects.create(
            user=user,
            jti=token[api_settings.JTI_CLAIM],
            token=str(token),
            created_at=token.current_time,
            expires_at=datetime_from_epoch(token['exp']),
        )
    except DatabaseError:
        logger.warning('token_blacklist chưa sẵn sàng — bỏ qua ghi OutstandingToken', exc_info=True)


def _prune_expired(user):
    try:
        from rest_framework_simplejwt.token_blacklist.models import OutstandingToken
        OutstandingToken.objects.filter(user=user, expires_at__lt=timezone.now()).delete()
    except DatabaseError:
        pass


def issue_tokens(user, *, remember=False, auth_time=None, must_change=False):
    """Cấp cặp token mới. auth_time = None → lúc này (vừa nhập mật khẩu)."""
    now = timezone.now()
    token = RefreshToken()
    token[api_settings.USER_ID_CLAIM] = getattr(user, api_settings.USER_ID_FIELD)
    token[api_settings.REVOKE_TOKEN_CLAIM] = get_md5_hash_password(user.password)
    token[CLAIM_REMEMBER] = bool(remember)
    token[CLAIM_AUTH_TIME] = int(auth_time if auth_time is not None else now.timestamp())
    if must_change:
        token[CLAIM_PWD_CHANGE] = True
    token.set_exp(from_time=now, lifetime=_refresh_exp(user, remember, token[CLAIM_AUTH_TIME], now) - now)
    _prune_expired(user)
    _outstanding(token, user)
    return {'access': str(token.access_token), 'refresh': str(token)}


class _SignedRefresh(RefreshToken):
    """Kiểm chữ ký + hạn + loại token; blacklist kiểm riêng (có thời gian ân hạn)."""

    def check_blacklist(self):
        return None


def _blacklisted_at(jti):
    try:
        from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken
        row = BlacklistedToken.objects.filter(token__jti=jti).only('blacklisted_at').first()
        return row.blacklisted_at if row else None
    except DatabaseError:
        return None


def _blacklist(jti):
    try:
        from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken
        outstanding = OutstandingToken.objects.filter(jti=jti).first()
        if outstanding:
            BlacklistedToken.objects.get_or_create(token=outstanding)
    except DatabaseError:
        logger.warning('token_blacklist chưa sẵn sàng — không blacklist được', exc_info=True)


def decode_refresh(raw):
    try:
        return _SignedRefresh(raw)
    except TokenError as exc:
        raise SessionExpired(str(exc)) from exc


def rotate_refresh(raw):
    """Đổi refresh token cũ lấy cặp mới. Lỗi → SessionExpired (frontend về trang đăng nhập)."""
    from app.models import User

    token = decode_refresh(raw)
    jti = token.get(api_settings.JTI_CLAIM)
    revoked_at = _blacklisted_at(jti)
    if revoked_at and (timezone.now() - revoked_at).total_seconds() > REUSE_GRACE_SECONDS:
        raise SessionExpired('Phiên đã kết thúc')

    user = User.objects.filter(pk=token.get(api_settings.USER_ID_CLAIM)).first()
    if user is None or not user.is_active:
        raise SessionExpired('Tài khoản không còn hoạt động')
    if token.get(api_settings.REVOKE_TOKEN_CLAIM) != get_md5_hash_password(user.password):
        raise SessionExpired('Mật khẩu đã đổi')

    remember = bool(token.get(CLAIM_REMEMBER))
    # Token cấp trước khi có claim auth_time: tính từ lúc cấp (iat).
    auth_time = int(token.get(CLAIM_AUTH_TIME) or token.get('iat') or timezone.now().timestamp())
    _, cap = limits_for(user, remember)
    if timezone.now() >= datetime_from_epoch(auth_time) + cap:
        raise SessionExpired('Đã quá thời hạn tối đa, vui lòng đăng nhập lại')

    if not revoked_at:
        _blacklist(jti)
    return issue_tokens(
        user, remember=remember, auth_time=auth_time,
        must_change=bool(token.get(CLAIM_PWD_CHANGE)),
    )


def revoke_refresh(raw):
    """Đăng xuất: blacklist refresh token (không lỗi nếu token đã hỏng / hết hạn)."""
    try:
        token = decode_refresh(raw)
    except SessionExpired:
        return False
    _blacklist(token.get(api_settings.JTI_CLAIM))
    return True
