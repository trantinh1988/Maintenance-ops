"""Chặn gửi rác vào webhook công khai của bot (Telegram, Zalo) — 2026-12-05.

Link webhook không phải bí mật (đường dẫn cố định trong mã); lớp bảo vệ là header secret = HMAC(SECRET_KEY, token).
Tin sai secret đã bị trả 403, nhưng không giới hạn số lần thì kẻ xấu gửi dồn dập được: mỗi lần máy chủ vẫn đọc
cài đặt từ CSDL, tính HMAC và ghi một dòng cảnh báo vào log.

Chỉ đếm lần **bị từ chối** theo IP (`auth_views.client_ip`, cùng luật proxy với đăng nhập): tin hợp lệ của Telegram /
Zalo không bao giờ bị đếm, nên giờ cao điểm nhiều người cùng nhắn bot không bị chặn nhầm (mọi tin thật đến từ vài
IP của Telegram / Zalo). Quá `FAIL_LIMIT` lần sai trong `WINDOW` giây → IP đó bị chặn `BLOCK_SECONDS` giây: trả 429
ngay, không đọc CSDL, không ghi log. Log chỉ ghi lần sai đầu tiên của mỗi cửa sổ và lúc bắt đầu chặn.

Bấm «Bật webhook» (đổi token / secret) → `reset(scope)` đổi thế hệ khóa cache: IP của Telegram / Zalo từng gửi sai
secret trong lúc chưa bật lại webhook không còn bị chặn. Cache lỗi → cho qua (không chặn nhầm).
"""
import logging

from django.core.cache import cache

logger = logging.getLogger(__name__)

FAIL_LIMIT = 20
WINDOW = 60
BLOCK_SECONDS = 600


def _gen(scope):
    try:
        return cache.get(f'wh:gen:{scope}') or 0
    except Exception:
        return 0


def _keys(scope, ip):
    gen = _gen(scope)
    return f'wh:fail:{scope}:{gen}:{ip}', f'wh:block:{scope}:{gen}:{ip}'


def client_ip(request):
    from app.auth_views import client_ip as resolve

    try:
        return resolve(request) or 'unknown'
    except Exception:
        return request.META.get('REMOTE_ADDR') or 'unknown'


def is_blocked(scope, ip):
    _fail_key, block_key = _keys(scope, ip)
    try:
        return bool(cache.get(block_key))
    except Exception:
        return False


def record_failure(scope, ip):
    """Ghi một lần sai secret. Trả True nếu nên ghi log (lần sai đầu của cửa sổ, hoặc vừa bắt đầu chặn)."""
    fail_key, block_key = _keys(scope, ip)
    try:
        if cache.add(fail_key, 1, WINDOW):
            return True
        count = cache.incr(fail_key)
    except Exception:
        return True
    if count >= FAIL_LIMIT:
        try:
            first = cache.add(block_key, 1, BLOCK_SECONDS)
        except Exception:
            return True
        if first:
            logger.warning('%s webhook: %s gửi sai secret %s lần / %s giây — chặn %s phút',
                           scope, ip, count, WINDOW, BLOCK_SECONDS // 60)
        return False
    return False


def reset(scope):
    """Bật lại webhook: bỏ mọi bộ đếm / lệnh chặn cũ của scope này."""
    key = f'wh:gen:{scope}'
    try:
        if not cache.add(key, 1, None):
            cache.incr(key)
    except Exception:
        logger.warning('webhook guard reset failed', exc_info=True)
