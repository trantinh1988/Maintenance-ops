"""Model Gemini: hạn mức gói miễn phí, chọn model theo việc, trạng thái model, lượt đã dùng, giãn request.

Hạn mức lấy từ trang Rate limits của Google AI Studio của tài khoản (2026-10-29), gói miễn phí:
- Flash (3.8 / 3.6 / 3 Flash): 5 request / phút, 20 request / ngày — đọc ảnh tốt → ưu tiên cho OCR.
- Flash-Lite (3.5 / 3.1 Flash Lite): 15 request / phút, 500 request / ngày → ưu tiên cho dịch (nhiều lô).
- Pro, 2 Flash: 0 (không có trong gói miễn phí) → không tự chọn.
- 3.7 Flash, 3.5 Flash có trong danh sách API nhưng không có trên trang hạn mức → xếp cuối.
Đổi gói / Google đổi hạn mức: sửa FREE_TIER. Hạn mức ngày đặt lại lúc 0 giờ giờ Thái Bình Dương.

Trợ lý tra cứu (`chat`): một câu hỏi tốn 2–4 request (gọi hàm đọc dữ liệu rồi tổng hợp) → xếp như dịch,
Flash-Lite trước (500 / ngày, 15 / phút ≈ 4 giây giữa hai request); Flash 20 / ngày chỉ đủ ~6 câu nên để dự phòng.
Mọi model trong FREE_TIER còn lượt đều hỗ trợ function calling (tài liệu Google, 2026-10).

Trạng thái model (cache, dùng chung mọi tiến trình): `slow` (không phản hồi, bỏ qua 30 phút),
`quota_day` (hết lượt hôm nay, bỏ qua tới khi đặt lại), `retired` (Google ngừng, bỏ qua 7 ngày);
`ok` = vừa chạy được (6 giờ, không cần gửi thử lại).
Lượt đã dùng = số request generateContent do ứng dụng này gửi trong ngày (theo giờ Thái Bình Dương);
không gồm lượt dùng ở nơi khác (AI Studio) nên chỉ là ước tính.
"""
import datetime as dt
import re
import time

TASKS = ('translate', 'ocr', 'chat')
AUTO = 'auto'
# Model mặc định khi chưa lấy được danh sách model của key.
TASK_DEFAULTS = {'translate': 'gemini-3.5-flash-lite', 'ocr': 'gemini-3.8-flash', 'chat': 'gemini-3.5-flash-lite'}
# Việc cần nhiều lượt / ngày: xếp model theo hạn mức ngày (Flash-Lite trước).
MANY_REQUEST_TASKS = frozenset({'translate', 'chat'})

# model → (request / phút, request / ngày) của gói miễn phí. 0 = không có trong gói.
FREE_TIER = {
    'gemini-3.8-flash': (5, 20),
    'gemini-3.6-flash': (5, 20),
    'gemini-3-flash-preview': (5, 20),
    # Trang hạn mức còn ghi 5 / 20 nhưng API báo "no longer available" (2026-10) → không tự chọn.
    'gemini-2.5-flash': (0, 0),
    'gemini-3.5-flash-lite': (15, 500),
    'gemini-3.1-flash-lite': (15, 500),
    'gemini-2.5-flash-lite': (10, 20),
    'gemini-2.5-pro': (0, 0),
    'gemini-3.1-pro-preview': (0, 0),
    'gemini-2.0-flash': (0, 0),
    'gemini-2.0-flash-lite': (0, 0),
}
LABELS = {
    'gemini-3.8-flash': 'Gemini 3.8 Flash',
    'gemini-3.6-flash': 'Gemini 3.6 Flash',
    'gemini-3-flash-preview': 'Gemini 3 Flash',
    'gemini-2.5-flash': 'Gemini 2.5 Flash',
    'gemini-3.5-flash-lite': 'Gemini 3.5 Flash Lite',
    'gemini-3.1-flash-lite': 'Gemini 3.1 Flash Lite',
    'gemini-2.5-flash-lite': 'Gemini 2.5 Flash Lite',
}
# Model không có trên trang hạn mức: coi như 5 request / phút để không bị chặn theo phút.
UNKNOWN_RPM = 5

SLOW_SECONDS = 30 * 60
RETIRED_SECONDS = 7 * 24 * 60 * 60
OK_SECONDS = 6 * 60 * 60
USAGE_TTL_SECONDS = 2 * 24 * 60 * 60
# Giãn thêm 10% so với hạn mức phút để không chạm trần khi đồng hồ hai bên lệch.
PACE_MARGIN = 1.1
MAX_PACE_WAIT_SECONDS = 70

_VERSION_RE = re.compile(r'^gemini-(\d+(?:\.\d+)?)-(flash|pro)(-lite)?(.*)$')
_USABLE_EXCLUDE_RE = re.compile(r'image|tts|audio|live|vision|embedding|thinking|computer|customtools|transcribe|robotics')

STATUS_LABELS = {
    'ok': 'Đang chạy tốt',
    'slow': 'Không phản hồi',
    'quota_day': 'Hết lượt hôm nay',
    'retired': 'Google đã ngừng',
    'unknown': 'Chưa dùng',
}


def _cache():
    from django.core.cache import cache

    return cache


# ---------- Thời gian đặt lại hạn mức ngày ----------

def _pacific_now():
    try:
        from zoneinfo import ZoneInfo

        return dt.datetime.now(ZoneInfo('America/Los_Angeles'))
    except Exception:
        # Máy chủ thiếu dữ liệu múi giờ: lấy UTC−8 (lệch tối đa 1 giờ khi có giờ mùa hè).
        return dt.datetime.now(dt.timezone(dt.timedelta(hours=-8)))


def quota_day():
    """Ngày tính hạn mức (theo giờ Thái Bình Dương), vd. '2026-10-29'."""
    return _pacific_now().date().isoformat()


def quota_reset_at():
    """Thời điểm hạn mức ngày đặt lại (datetime có múi giờ)."""
    now = _pacific_now()
    return (now + dt.timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)


def seconds_until_reset():
    return max(60, int((quota_reset_at() - _pacific_now()).total_seconds()))


# ---------- Danh mục ----------

def limits(model):
    """(request / phút, request / ngày); None = không có trên trang hạn mức."""
    return FREE_TIER.get(model)


def label(model):
    return LABELS.get(model) or model


def is_usable_name(name):
    return bool(_VERSION_RE.match(name or '')) and not _USABLE_EXCLUDE_RE.search(name or '')


def _version(name):
    match = _VERSION_RE.match(name)
    return float(match.group(1)) if match else 0.0


def _is_lite(name):
    match = _VERSION_RE.match(name)
    return bool(match and match.group(3))


def _is_pro(name):
    match = _VERSION_RE.match(name)
    return bool(match and match.group(2) == 'pro')


def _unstable(name):
    match = _VERSION_RE.match(name)
    return bool(match and re.search(r'preview|exp|latest|\d{2}-\d{2}', match.group(4) or ''))


def order_for_task(names, task):
    """Model của key xếp theo thứ tự nên dùng cho việc; bỏ model không có trong gói miễn phí (hạn mức 0).

    Dịch, trợ lý tra cứu: nhiều lượt / ngày trước (Flash-Lite 500), rồi mới đến Flash. OCR: Flash (đọc ảnh
    tốt) trước, hết lượt thì Flash-Lite. Model không có trên trang hạn mức xếp cuối.
    """
    usable = []
    for name in dict.fromkeys(names or []):
        if not is_usable_name(name):
            continue
        known = limits(name)
        if known is not None and known[1] == 0:
            continue
        usable.append(name)

    def key(name):
        known = limits(name)
        listed = known is not None
        rpd = known[1] if known else 0
        if task in MANY_REQUEST_TASKS:
            return (not listed, -rpd, _is_pro(name), _unstable(name), -_version(name), name)
        return (not listed, _is_pro(name), _is_lite(name), _unstable(name), -_version(name), name)

    return sorted(usable, key=key)


# ---------- Trạng thái model ----------

def mark(model, status, seconds=None):
    """Đánh dấu model không dùng được: slow | quota_day | retired."""
    ttl = seconds or {'slow': SLOW_SECONDS, 'retired': RETIRED_SECONDS}.get(status) or seconds_until_reset()
    try:
        _cache().set(f'gemini_skip:{model}', status, ttl)
        _cache().delete(f'gemini_ok:{model}')
    except Exception:
        pass


def mark_ok(model):
    try:
        _cache().set(f'gemini_ok:{model}', 1, OK_SECONDS)
        if _cache().get(f'gemini_skip:{model}') == 'slow':
            _cache().delete(f'gemini_skip:{model}')
    except Exception:
        pass


def skip_reason(model):
    """'' nếu dùng được, ngược lại slow | quota_day | retired."""
    try:
        return _cache().get(f'gemini_skip:{model}') or ''
    except Exception:
        return ''


def is_ok(model):
    try:
        return bool(_cache().get(f'gemini_ok:{model}'))
    except Exception:
        return False


def status(model):
    return skip_reason(model) or ('ok' if is_ok(model) else 'unknown')


# ---------- Lượt đã dùng + giãn request ----------

def record_request(model):
    key = f'gemini_used:{model}:{quota_day()}'
    try:
        cache = _cache()
        if not cache.add(key, 1, USAGE_TTL_SECONDS):
            cache.incr(key)
    except Exception:
        pass


def used_today(model):
    try:
        return int(_cache().get(f'gemini_used:{model}:{quota_day()}') or 0)
    except Exception:
        return 0


def left_today(model):
    known = limits(model)
    if not known:
        return None
    return max(0, known[1] - used_today(model))


def pace(model):
    """Chờ đủ khoảng cách giữa hai request cùng model theo hạn mức phút (dùng chung mọi tiến trình)."""
    known = limits(model)
    rpm = known[0] if known and known[0] else UNKNOWN_RPM
    interval = 60.0 / rpm * PACE_MARGIN
    key = f'gemini_next:{model}'
    try:
        cache = _cache()
        now = time.time()
        next_at = float(cache.get(key) or 0)
        wait = min(MAX_PACE_WAIT_SECONDS, max(0.0, next_at - now))
        cache.set(key, max(now, next_at) + interval, 120)
    except Exception:
        return 0.0
    if wait > 0:
        time.sleep(wait)
    return wait


def pick(names, task, configured=''):
    """Model dùng cho việc: model chọn tay nếu còn dùng được, không thì model tốt nhất còn lượt."""
    if configured and configured != AUTO and not skip_reason(configured):
        return configured
    for name in order_for_task(names, task):
        if not skip_reason(name):
            return name
    return configured if configured and configured != AUTO else TASK_DEFAULTS[task]


def catalog(names, task_models=None):
    """Bảng cho trang Cài đặt: model gói miễn phí + model của key, kèm hạn mức, lượt dùng, trạng thái."""
    task_models = task_models or {}
    rows = []
    shown = [name for name in FREE_TIER if FREE_TIER[name][1] > 0]
    shown += [name for name in order_for_task(names, 'ocr') if name not in shown]
    available = set(names or [])
    for name in shown:
        known = limits(name)
        current = status(name)
        rows.append({
            'model': name,
            'label': label(name),
            'rpm': known[0] if known else None,
            'rpd': known[1] if known else None,
            'used_today': used_today(name),
            'left_today': left_today(name),
            'status': current,
            'status_label': STATUS_LABELS[current],
            'in_key': name in available if available else None,
            'tasks': [task for task, model in task_models.items() if model == name],
        })
    return rows


def left_for_task(names, task):
    """Ước tính lượt còn lại hôm nay cho một việc (cộng các model gói miễn phí còn dùng được)."""
    total = 0
    for name in order_for_task(names, task):
        if skip_reason(name) in ('quota_day', 'retired'):
            continue
        left = left_today(name)
        if left:
            total += left
    return total
