"""Thread-local current user — JWT-aware for DRF API requests."""
from __future__ import annotations

import threading

_thread_locals = threading.local()


def get_current_user():
    return getattr(_thread_locals, 'user', None)


# Nguyên nhân rút người khỏi lưới phân công (2026-11-16): FE gửi header X-Staffing-Reason (encodeURIComponent)
# khi lưu lưới mà có người bị rút; queue_staffing_delta đọc để đưa vào tin Telegram «rút khỏi phân công».
STAFFING_REASON_HEADER = 'HTTP_X_STAFFING_REASON'
STAFFING_REASON_MAX = 300


def get_staffing_reason():
    return getattr(_thread_locals, 'staffing_reason', '') or ''


def set_staffing_reason(text) -> None:
    _thread_locals.staffing_reason = ' '.join(str(text or '').split())[:STAFFING_REASON_MAX]


def _staffing_reason_from(request):
    raw = request.META.get(STAFFING_REASON_HEADER) or ''
    if not raw:
        return ''
    from urllib.parse import unquote
    try:
        return unquote(raw)
    except Exception:
        return ''


def set_current_user(user) -> None:
    _thread_locals.user = user


def _user_from_bearer(request):
    auth = request.META.get('HTTP_AUTHORIZATION') or ''
    if not auth.startswith('Bearer '):
        return None
    try:
        from rest_framework_simplejwt.tokens import AccessToken
        from app.models import User

        token = AccessToken(auth.split(' ', 1)[1])
        user_id = token.get('user_id')
        if not user_id:
            return None
        return User.objects.filter(pk=user_id).first()
    except Exception:
        return None


class CurrentUserMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        user = None
        if hasattr(request, 'user') and getattr(request.user, 'is_authenticated', False):
            user = request.user
        else:
            user = _user_from_bearer(request)
        set_current_user(user)
        set_staffing_reason(_staffing_reason_from(request))
        try:
            from app.signals_activity_log import reset_request_activity_dedup
            reset_request_activity_dedup()
        except Exception:
            pass
        try:
            return self.get_response(request)
        finally:
            set_current_user(None)
            set_staffing_reason('')
