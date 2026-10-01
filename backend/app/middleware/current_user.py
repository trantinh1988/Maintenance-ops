"""Thread-local current user — JWT-aware for DRF API requests."""
from __future__ import annotations

import threading

_thread_locals = threading.local()


def get_current_user():
    return getattr(_thread_locals, 'user', None)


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
        try:
            from app.signals_activity_log import reset_request_activity_dedup
            reset_request_activity_dedup()
        except Exception:
            pass
        try:
            return self.get_response(request)
        finally:
            set_current_user(None)
