"""Cài đặt Trợ lý tra cứu — các cột `chat_*` của GeminiSettings (Hệ thống → Cài đặt).

Model: biến môi trường GEMINI_CHAT_MODEL (nếu đặt) > ô "Trợ lý tra cứu" trên trang Cài đặt ('auto' = theo hạn mức
gói miễn phí, services/gemini_models.py: Flash-Lite trước, Flash dự phòng). Không ghi cứng tên model trong code.
"""
import os

from app.services import gemini_models as gm
from app.services import gemini_translate as gt

DEFAULT_USER_DAILY_LIMIT = 30
DEFAULT_DAILY_BUDGET = 300
MAX_USER_DAILY_LIMIT = 500
MAX_DAILY_BUDGET = 10000


def env_model():
    name = (os.getenv('GEMINI_CHAT_MODEL') or '').strip()
    return name if gt.MODEL_NAME_RE.match(name) else ''


def configured_model(row):
    return env_model() or gt.configured_model(row, 'chat')


def resolved_model(row):
    return gm.pick(gt.known_models(gt.api_key(row)), 'chat', configured_model(row))


def enabled(row):
    return bool(row is not None and getattr(row, 'chat_enabled', True))


def user_daily_limit(row):
    return int(getattr(row, 'chat_user_daily_limit', None) or DEFAULT_USER_DAILY_LIMIT)


def daily_budget(row):
    return int(getattr(row, 'chat_daily_budget', None) or DEFAULT_DAILY_BUDGET)


def payload(row):
    """Khối `assistant` của trang Cài đặt."""
    from app.services.assistant import store

    if row is None or not hasattr(row, 'chat_enabled'):
        return {'available': False}
    names = gt.cached_models(gt.api_key(row))
    return {
        'available': True,
        'enabled': enabled(row),
        'user_daily_limit': user_daily_limit(row),
        'daily_budget': daily_budget(row),
        'requests_today': store.requests_today(),
        'env_model': env_model(),
        'resolved_model': gm.pick(names, 'chat', configured_model(row)),
    }


def _int_in(value, low, high, label):
    try:
        number = int(value)
    except (TypeError, ValueError):
        raise gt.GeminiError(f'{label} phải là số nguyên.') from None
    if not low <= number <= high:
        raise gt.GeminiError(f'{label} phải trong khoảng {low}–{high}.')
    return number


def apply(row, data):
    """Lưu `assistant_enabled`, `assistant_user_daily_limit`, `assistant_daily_budget` (model lưu qua gemini_chat_model)."""
    fields = []
    if 'assistant_enabled' in data:
        row.chat_enabled = bool(data.get('assistant_enabled'))
        fields.append('chat_enabled')
    if 'assistant_user_daily_limit' in data:
        row.chat_user_daily_limit = _int_in(data['assistant_user_daily_limit'], 1, MAX_USER_DAILY_LIMIT, 'Số câu hỏi / người / ngày')
        fields.append('chat_user_daily_limit')
    if 'assistant_daily_budget' in data:
        row.chat_daily_budget = _int_in(data['assistant_daily_budget'], 10, MAX_DAILY_BUDGET, 'Số request / ngày')
        fields.append('chat_daily_budget')
    if fields:
        row.save(update_fields=[*fields, 'updated_at'])
    return row
