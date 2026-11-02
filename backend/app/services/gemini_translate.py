"""Dịch văn bản bằng Google Gemini (công cụ PDF sang Word / Excel) và cài đặt API key.

Gọi REST API generateContent bằng urllib (như bot Telegram, Google Drive) — không cần thư viện
google-genai, không phải build lại image. Văn bản gửi theo lô dạng mảng JSON và yêu cầu trả về
mảng JSON cùng độ dài, nên thứ tự đoạn / ô được giữ nguyên.

Chọn model theo việc (services/gemini_models.py, hạn mức gói miễn phí của tài khoản): dịch dùng
Flash-Lite (500 request / ngày), OCR dùng Flash (đọc ảnh tốt, 20 request / ngày). Cài đặt để "Tự động"
hoặc chọn tay từng việc. Khi model đang dùng bị Google ngừng, không phản hồi, hoặc hết lượt hôm nay
(429 PerDay), ModelCaller đổi sang model kế tiếp còn dùng được; hết lượt theo phút (429 PerMinute)
thì chờ đúng thời gian Google báo. Request cùng model được giãn theo hạn mức phút (`gemini_models.pace`).

API key lưu mã hóa bằng secret_box, không bao giờ trả ra API (chỉ `has_key` + bản che).
"""
import hashlib
import json
import logging
import re
import socket
import time
import urllib.error
import urllib.request

from django.utils import timezone

from app.secret_box import decrypt_secret, encrypt_secret
from app.services import gemini_models as gm

logger = logging.getLogger(__name__)

API_ROOT = 'https://generativelanguage.googleapis.com/v1beta'
AUTO = gm.AUTO
# Model mặc định của ModelCaller khi không chỉ định (OCR); dịch dùng gm.TASK_DEFAULTS['translate'].
DEFAULT_MODEL = gm.TASK_DEFAULTS['ocr']
MODEL_NAME_RE = re.compile(r'^gemini-[a-z0-9][a-z0-9.\-]{1,60}$')
_MODEL_IN_TEXT_RE = re.compile(r'models/(gemini-[a-z0-9][a-z0-9.\-]*[a-z0-9])')
_MODEL_VERSION_RE = re.compile(r'^gemini-(\d+(?:\.\d+)?)-(flash|pro)(-lite)?(.*)$')
_GENERATE_URL_RE = re.compile(r'/models/([^/:]+):generateContent$')
_RETRY_DELAY_RE = re.compile(r'^(\d+(?:\.\d+)?)s$')
MODELS_CACHE_SECONDS = 6 * 60 * 60
# Tối đa ngần này model thay thế trong một lần gọi.
MAX_MODEL_SWITCHES = 3
TIMEOUT_SECONDS = 90
# Một lô dịch ≤ 6000 ký tự: model Flash / Flash-Lite bình thường trả lời trong 5–20 giây.
TRANSLATE_TIMEOUT_SECONDS = 60
# Gửi thử model (trước request thật đầu tiên, và khi bấm Kiểm tra key).
PING_TIMEOUT_SECONDS = 20
# Nghỉ tối thiểu giữa hai request của cùng một lần dịch (giãn theo hạn mức phút làm ở gm.pace).
REQUEST_GAP_SECONDS = 0.5
RETRY_WAIT_SECONDS = (3, 8)
# Chờ tối đa khi Google báo hết lượt theo phút (RetryInfo.retryDelay, thường 10–60 giây).
MAX_QUOTA_WAIT_SECONDS = 70
QUOTA_RETRIES = 3
# Một lô: tối đa ngần này đoạn và ký tự (Gemini trả lời nhanh, ít lỗi JSON hơn với lô vừa phải).
BATCH_ITEMS = 40
BATCH_CHARS = 6000
_LETTER_RE = re.compile(r'[^\W\d_]', re.UNICODE)
TASK_FIELDS = {'translate': 'model', 'ocr': 'ocr_model', 'chat': 'chat_model'}
TASK_LABELS = {'translate': 'dịch', 'ocr': 'OCR', 'chat': 'trợ lý tra cứu'}

LANGUAGES = {
    'auto': 'Tự nhận diện',
    'vi': 'Tiếng Việt',
    'en': 'Tiếng Anh',
    'zh': 'Tiếng Trung (giản thể)',
    'ja': 'Tiếng Nhật',
    'ko': 'Tiếng Hàn',
    'fr': 'Tiếng Pháp',
    'de': 'Tiếng Đức',
    'ru': 'Tiếng Nga',
    'th': 'Tiếng Thái',
    'es': 'Tiếng Tây Ban Nha',
}

SYSTEM_PROMPT = (
    'Bạn là một dịch giả tài liệu kỹ thuật và chuyên ngành cao cấp. Hãy dịch đoạn văn bản sau sang {target}.\n'
    'Yêu cầu:\n'
    '1. Giữ nguyên cấu trúc, định dạng văn bản, bảng biểu, con số và ký hiệu kỹ thuật.\n'
    '2. Sử dụng thuật ngữ chuyên ngành chuẩn xác, văn phong {target_lower} mượt mà, tự nhiên theo ngữ cảnh.\n'
    '3. Không tự ý thêm lời chào hay câu hội thoại thừa, chỉ trả về đúng nội dung đã dịch.\n'
    '{source_line}'
    'Đầu vào là một mảng JSON các đoạn văn bản (mỗi phần tử là một đoạn văn hoặc một ô bảng). '
    'Trả về mảng JSON có đúng số phần tử và đúng thứ tự, phần tử thứ i là bản dịch của phần tử thứ i. '
    'Phần tử là mã, số hiệu, tên riêng không cần dịch thì giữ nguyên. '
    'Nếu phần tử có thẻ dạng <r1>…</r1>, <r2>…</r2> (đánh dấu chữ đậm / nghiêng / màu trong đoạn) '
    'thì giữ nguyên đủ các thẻ, mỗi thẻ bao quanh đúng phần bản dịch tương ứng; không thêm, không bỏ thẻ.'
)


class GeminiError(Exception):
    """Lỗi có câu báo cho người dùng.

    `kind`: auth | quota (hết lượt theo phút) | quota_day (hết lượt hôm nay) | network | slow | model
    | thinking | blocked | other. `suggested` = model Google gợi ý thay thế; `retry_after` = số giây
    Google yêu cầu chờ (429 theo phút).
    """

    def __init__(self, message, kind='other', suggested='', retry_after=None):
        super().__init__(message)
        self.kind = kind
        self.suggested = suggested
        self.retry_after = retry_after


def reset_time_label():
    """Giờ đặt lại hạn mức ngày theo giờ Việt Nam, vd. '14:00'."""
    reset = gm.quota_reset_at()
    try:
        from zoneinfo import ZoneInfo

        local = reset.astimezone(ZoneInfo('Asia/Ho_Chi_Minh'))
    except Exception:
        import datetime as dt

        local = reset.astimezone(dt.timezone(dt.timedelta(hours=7)))
    return local.strftime('%H:%M')


# ---------- Model ----------

def _model_rank(name):
    """Khóa sắp xếp chung: bản ổn định trước preview/exp, Flash trước Flash-Lite trước Pro, mới trước cũ."""
    match = _MODEL_VERSION_RE.match(name)
    if not match:
        return None
    version, family, lite, suffix = match.groups()
    unstable = bool(re.search(r'preview|exp|latest|\d{2}-\d{2}', suffix or ''))
    family_order = 0 if family == 'flash' and not lite else (1 if family == 'flash' else 2)
    return (unstable, family_order, -float(version), name)


def rank_models(names):
    """Model sinh chữ dùng được, xếp chung (bỏ embedding, ảnh, giọng nói…). Theo việc: gm.order_for_task."""
    usable = [name for name in set(names) if _model_rank(name) is not None and gm.is_usable_name(name)]
    return sorted(usable, key=_model_rank)


def _cache_key(key):
    return 'gemini_models:' + hashlib.sha256(key.encode('utf-8')).hexdigest()[:24]


def list_models(key, *, refresh=False):
    """Model có generateContent mà key này dùng được. Cache 6 giờ theo key (lấy danh sách không tốn lượt)."""
    from django.core.cache import cache

    cache_key = _cache_key(key)
    if not refresh:
        try:
            cached = cache.get(cache_key)
        except Exception:
            cached = None
        if cached:
            return cached
    names = []
    page_token = ''
    for _page in range(5):
        url = f'{API_ROOT}/models?pageSize=1000' + (f'&pageToken={page_token}' if page_token else '')
        body = _request('GET', url, key)
        for item in body.get('models') or []:
            if 'generateContent' in (item.get('supportedGenerationMethods') or []):
                names.append(str(item.get('name') or '').replace('models/', '', 1))
        page_token = body.get('nextPageToken') or ''
        if not page_token:
            break
    ranked = rank_models(names)
    try:
        cache.set(cache_key, ranked, MODELS_CACHE_SECONDS)
    except Exception:
        pass
    return ranked


def cached_models(key):
    from django.core.cache import cache

    if not key:
        return []
    try:
        return cache.get(_cache_key(key)) or []
    except Exception:
        return []


def known_models(key):
    """Danh sách model của key: cache, không có thì hỏi Google (miễn phí); lỗi thì rỗng."""
    names = cached_models(key)
    if names or not key:
        return names
    try:
        return list_models(key)
    except GeminiError as exc:
        logger.warning('gemini list models failed: %s', exc)
        return []


# Tên cũ, giữ cho code / test đang gọi.
def mark_slow(model):
    gm.mark(model, 'slow')


def is_slow(model):
    return gm.skip_reason(model) == 'slow'


def mark_ok(model):
    gm.mark_ok(model)


def is_ok(model):
    return gm.is_ok(model)


def ping_model(key, model):
    """Gửi một câu ngắn; trả về số giây hoặc raise GeminiError (slow / model / quota_day / auth …)."""
    started = time.monotonic()
    _request('POST', f'{API_ROOT}/models/{model}:generateContent', key,
             {'contents': [{'role': 'user', 'parts': [{'text': 'OK'}]}], 'generationConfig': {'maxOutputTokens': 8}},
             timeout=PING_TIMEOUT_SECONDS)
    return round(time.monotonic() - started, 1)


# ---------- Cài đặt ----------

def get_settings():
    """Dòng cài đặt, hoặc None khi CSDL chưa có bảng (chưa chạy migrate)."""
    from django.db import connection
    from app.models import GeminiSettings

    try:
        if GeminiSettings._meta.db_table not in connection.introspection.table_names():
            return None
        row, _created = GeminiSettings.objects.get_or_create(pk=1)
        return row
    except Exception:
        logger.exception('gemini settings unavailable')
        return None


def api_key(row):
    return decrypt_secret(row.api_key) if row is not None else ''


def configured_model(row, task='translate'):
    """Giá trị lưu trong cài đặt cho việc: 'auto' hoặc tên model."""
    name = (getattr(row, TASK_FIELDS[task], '') or '').strip() if row is not None else ''
    return name if MODEL_NAME_RE.match(name) else AUTO


def model_for(row, task='translate'):
    """Model sẽ dùng cho việc (đã giải 'Tự động' theo hạn mức và trạng thái model)."""
    return gm.pick(known_models(api_key(row)), task, configured_model(row, task))


def model_name(row):
    """Model dùng cho dịch (tên cũ)."""
    return model_for(row, 'translate')


def remember_model(name, task='translate'):
    """Model chọn tay bị Google ngừng → lưu model thay thế. Đang để Tự động thì không cần lưu."""
    row = get_settings()
    field = TASK_FIELDS[task]
    if row is None or not MODEL_NAME_RE.match(name or ''):
        return
    current = configured_model(row, task)
    if current == AUTO or current == name:
        return
    setattr(row, field, name)
    row.save(update_fields=[field, 'updated_at'])
    logger.info('gemini %s model switched %s -> %s', task, current, name)


def is_ready():
    return bool(api_key(get_settings()))


def mask_key(key):
    key = str(key or '')
    if not key:
        return ''
    if len(key) <= 10:
        return '•' * len(key)
    return f'{key[:4]}••••••••{key[-4:]}'


def quota_summary(names):
    """Lượt còn lại hôm nay (ước tính) theo việc + giờ đặt lại — cho trang Cài đặt và công cụ PDF."""
    return {
        'translate_left': gm.left_for_task(names, 'translate'),
        'ocr_left': gm.left_for_task(names, 'ocr'),
        'chat_left': gm.left_for_task(names, 'chat'),
        'reset_at': reset_time_label(),
    }


def settings_payload(row):
    if row is None:
        return {
            'available': False,
            'has_key': False,
            'key_masked': '',
            'model': AUTO,
            'ocr_model': AUTO,
            'chat_model': AUTO,
            'resolved': dict(gm.TASK_DEFAULTS),
            'models': [],
            'catalog': gm.catalog([]),
            'quota': quota_summary([]),
            'key_ok': None,
            'key_checked_at': None,
            'updated_by': '',
            'updated_at': None,
        }
    key = api_key(row)
    names = cached_models(key)
    resolved = {task: gm.pick(names, task, configured_model(row, task)) for task in gm.TASKS}
    choices = list(dict.fromkeys([
        *gm.order_for_task(names, 'ocr'),
        *[name for name, (_rpm, rpd) in gm.FREE_TIER.items() if rpd and not names],
        *[configured_model(row, task) for task in gm.TASKS if configured_model(row, task) != AUTO],
    ]))
    return {
        'available': True,
        'has_key': bool(key),
        'key_masked': mask_key(key),
        'model': configured_model(row, 'translate'),
        'ocr_model': configured_model(row, 'ocr'),
        'chat_model': configured_model(row, 'chat'),
        'resolved': resolved,
        'models': [{'value': name, 'label': gm.label(name), 'limits': gm.limits(name)} for name in choices],
        'models_discovered': bool(names),
        'catalog': gm.catalog(names, resolved),
        'quota': quota_summary(names),
        'key_ok': row.key_ok if key else None,
        'key_checked_at': row.key_checked_at.isoformat() if row.key_checked_at and key else None,
        'updated_by': row.updated_by,
        'updated_at': row.updated_at.isoformat() if row.updated_at else None,
    }


def _clean_model_choice(value):
    model = str(value or '').strip().replace('models/', '', 1)
    if model in ('', AUTO):
        return AUTO
    if not MODEL_NAME_RE.match(model):
        raise GeminiError('Tên model không hợp lệ (vd. gemini-3.5-flash-lite).')
    return model


def apply_settings(row, data, user=None):
    """Lưu cài đặt. `gemini_api_key` trống = giữ key cũ; `clear_gemini_key` = xóa key.
    `gemini_model` (dịch) / `gemini_ocr_model` (OCR) / `gemini_chat_model` (trợ lý tra cứu): 'auto' hoặc tên model."""
    fields = ['updated_by', 'updated_at']
    if data.get('clear_gemini_key'):
        row.api_key = ''
        row.key_ok = None
        row.key_checked_at = None
        fields += ['api_key', 'key_ok', 'key_checked_at']
    else:
        new_key = str(data.get('gemini_api_key') or '').strip()
        if new_key:
            if len(new_key) < 20 or re.search(r'\s', new_key):
                raise GeminiError('API key không đúng dạng. Sao chép lại key từ Google AI Studio (bắt đầu bằng "AIza").')
            row.api_key = encrypt_secret(new_key)
            row.key_ok = None
            row.key_checked_at = None
            fields += ['api_key', 'key_ok', 'key_checked_at']
    for name, field in (('gemini_model', 'model'), ('gemini_ocr_model', 'ocr_model'), ('gemini_chat_model', 'chat_model')):
        if name in data:
            setattr(row, field, _clean_model_choice(data.get(name)))
            fields.append(field)
    row.updated_by = (getattr(user, 'full_name', '') or getattr(user, 'username', '') or '')[:150]
    row.save(update_fields=fields)
    return row


def check_key(row):
    """Kiểm tra key: lấy danh sách model (miễn phí), bỏ model chọn tay đã bị ngừng, gửi thử model dịch.

    Model OCR (Flash, 20 lượt / ngày) không gửi thử để đỡ tốn lượt; trạng thái của nó cập nhật khi chạy thật.
    Lưu kết quả, raise GeminiError khi key sai.
    """
    key = api_key(row)
    if not key:
        raise GeminiError('Chưa nhập API key.', kind='auth')
    try:
        models = list_models(key, refresh=True)
    except GeminiError as exc:
        if exc.kind == 'auth':
            row.key_ok = False
            row.key_checked_at = timezone.now()
            row.save(update_fields=['key_ok', 'key_checked_at', 'updated_at'])
        raise
    fields = ['key_ok', 'key_checked_at', 'updated_at']
    switched = []

    def drop(task, reason):
        field = TASK_FIELDS[task]
        switched.append({'task': task, 'from': getattr(row, field), 'reason': reason})
        setattr(row, field, AUTO)
        fields.append(field)

    for task in gm.TASKS:
        chosen = configured_model(row, task)
        if chosen != AUTO and models and chosen not in models:
            gm.mark(chosen, 'retired')
            drop(task, 'retired')

    ping_seconds = None
    for _attempt in range(MAX_MODEL_SWITCHES + 1):
        name = gm.pick(models, 'translate', configured_model(row, 'translate'))
        try:
            ping_seconds = ping_model(key, name)
        except GeminiError as exc:
            if exc.kind == 'auth':
                raise
            status = {'slow': 'slow', 'model': 'retired', 'quota_day': 'quota_day'}.get(exc.kind)
            if not status:
                break
            gm.mark(name, status)
            if configured_model(row, 'translate') == name:
                drop('translate', status)
            continue
        gm.mark_ok(name)
        break
    row.key_ok = True
    row.key_checked_at = timezone.now()
    row.save(update_fields=list(dict.fromkeys(fields)))
    resolved = {task: gm.pick(models, task, configured_model(row, task)) for task in gm.TASKS}
    return {
        'model': resolved['translate'],
        'ocr_model': resolved['ocr'],
        'ping_seconds': ping_seconds,
        'switched': switched,
        'models': models,
    }


# ---------- Gọi API ----------

def _quota_error(error, text):
    """429: hết lượt theo ngày (đổi model) hay theo phút (chờ retryDelay rồi thử lại)."""
    per_day = 'per day' in text.lower() or 'perday' in text.lower().replace(' ', '')
    retry_after = None
    for item in error.get('details') or []:
        if not isinstance(item, dict):
            continue
        for violation in item.get('violations') or []:
            quota_id = str((violation or {}).get('quotaId') or '')
            if 'PerDay' in quota_id:
                per_day = True
        match = _RETRY_DELAY_RE.match(str(item.get('retryDelay') or ''))
        if match:
            retry_after = float(match.group(1))
    if per_day:
        return GeminiError(
            f'Model đã hết lượt dùng miễn phí hôm nay (đặt lại lúc {reset_time_label()} giờ Việt Nam).',
            kind='quota_day',
        )
    return GeminiError(
        'Gemini đang giới hạn số request mỗi phút của gói miễn phí. Chờ ít phút rồi thử lại, hoặc dịch ít trang hơn.',
        kind='quota', retry_after=retry_after,
    )


def _error_from_http(exc):
    try:
        body = json.loads(exc.read().decode('utf-8', 'replace'))
    except Exception:
        body = {}
    error = body.get('error') if isinstance(body, dict) else None
    error = error if isinstance(error, dict) else {}
    text = str(error.get('message') or '')
    reasons = {str(item.get('reason') or '') for item in error.get('details') or [] if isinstance(item, dict)}
    code = exc.code
    lowered = text.lower()
    if code in (401, 403) or 'API_KEY_INVALID' in reasons or 'API key not valid' in text:
        return GeminiError('API key Gemini không hợp lệ hoặc đã bị thu hồi. Vào Hệ thống → Cài đặt để nhập lại key.', kind='auth')
    if code == 429:
        return _quota_error(error, text)
    if code == 404 or 'no longer available' in lowered or ('model' in lowered and 'not found' in lowered):
        suggestions = [name for name in _MODEL_IN_TEXT_RE.findall(text)]
        failing = suggestions[0] if suggestions else ''
        suggested = next((name for name in suggestions if name != failing), '')
        return GeminiError(f'Model Gemini không còn hỗ trợ: {text[:200]}', kind='model', suggested=suggested)
    if code == 400 and 'location' in lowered:
        return GeminiError('Gemini API chưa hỗ trợ khu vực của máy chủ.', kind='auth')
    if code >= 500:
        return GeminiError('Máy chủ Gemini đang quá tải hoặc lỗi tạm thời. Thử lại sau ít phút.', kind='network')
    if code == 400 and 'thinking' in lowered:
        return GeminiError(f'Model không nhận cấu hình thinking: {text[:200]}', kind='thinking')
    return GeminiError(f'Gemini báo lỗi ({code}): {text[:300] or exc.reason}')


def _request(method, url, key, payload=None, timeout=None):
    data = json.dumps(payload, ensure_ascii=False).encode('utf-8') if payload is not None else None
    request = urllib.request.Request(url, data=data, method=method)
    request.add_header('x-goog-api-key', key)
    if data is not None:
        request.add_header('Content-Type', 'application/json; charset=utf-8')
    generate = _GENERATE_URL_RE.search(url)
    model = generate.group(1) if generate else ''
    if model:
        # Giãn theo hạn mức phút của model (5 / phút với Flash miễn phí → ~13 giây một request).
        gm.pace(model)
    try:
        with urllib.request.urlopen(request, timeout=timeout or TIMEOUT_SECONDS) as response:
            body = json.loads(response.read().decode('utf-8'))
        if model:
            gm.record_request(model)
        return body
    except urllib.error.HTTPError as exc:
        error = _error_from_http(exc)
        if model and error.kind not in ('quota', 'quota_day'):
            gm.record_request(model)
        raise error from None
    except (socket.timeout, TimeoutError):
        # Đã kết nối và gửi xong nhưng model không trả lời kịp (urlopen chỉ bọc lỗi lúc kết nối
        # trong URLError). 2026-10: gemini-3.8-flash / 3.7-flash treo > 90 giây với cả câu "Say OK"
        # trong khi 3.5-flash trả lời sau 3 giây → coi là model chậm, đổi model chứ không thử lại.
        logger.warning('gemini read timeout: %s', url.rsplit('/', 1)[-1])
        if model:
            gm.record_request(model)
        raise GeminiError('Model Gemini không phản hồi kịp.', kind='slow') from None
    except (urllib.error.URLError, ConnectionError) as exc:
        logger.warning('gemini network error: %s', exc)
        raise GeminiError('Không kết nối được tới Google Gemini. Kiểm tra mạng Internet của máy chủ rồi thử lại.', kind='network') from None
    except ValueError:
        raise GeminiError('Gemini trả về dữ liệu không đọc được.') from None


def _response_text(body):
    feedback = body.get('promptFeedback') or {}
    if feedback.get('blockReason'):
        raise GeminiError('Gemini từ chối dịch một đoạn trong tài liệu (bộ lọc an toàn).', kind='blocked')
    candidates = body.get('candidates') or []
    if not candidates:
        raise GeminiError('Gemini không trả về bản dịch.')
    parts = (candidates[0].get('content') or {}).get('parts') or []
    # Model có suy luận có thể trả phần "thought" trước bản dịch.
    return ''.join(str(part.get('text') or '') for part in parts if not part.get('thought'))


def has_letters(text):
    return bool(_LETTER_RE.search(str(text or '')))


def _batches(texts):
    batch, size = [], 0
    for text in texts:
        if batch and (len(batch) >= BATCH_ITEMS or size + len(text) > BATCH_CHARS):
            yield batch
            batch, size = [], 0
        batch.append(text)
        size += len(text)
    if batch:
        yield batch


def thinking_config(model):
    """Dịch / OCR không cần suy luận dài: giảm thinking để nhanh và ít tốn quota hơn."""
    if model.startswith('gemini-2.5'):
        return {'thinkingBudget': 0}
    match = _MODEL_VERSION_RE.match(model)
    if match and float(match.group(1)) >= 3:
        return {'thinkingLevel': 'low'}
    return None


SKIP_STATUS = {'slow': 'slow', 'model': 'retired', 'quota_day': 'quota_day'}
SWITCH_REASONS = {'slow': 'không phản hồi', 'model': 'đã bị Google ngừng', 'quota_day': 'đã hết lượt hôm nay'}


class ModelCaller:
    """Gọi generateContent với cơ chế chung cho dịch (Translator) và OCR (gemini_ocr.PageLayoutReader).

    - hết lượt theo phút (429): chờ đúng `retryDelay` Google báo rồi thử lại; quá tải / mất mạng: chờ ngắn rồi thử lại;
    - model bị ngừng / không phản hồi / hết lượt hôm nay: đánh dấu (gm.mark) và đổi ngay sang model kế tiếp
      còn dùng được cho việc này (gợi ý của Google trước, rồi theo gm.order_for_task);
    - trước request thật đầu tiên, model chưa chạy được trong 6 giờ → gửi thử 1 câu (≤ 20 giây);
    - `on_status(text)` báo cho dòng tiến trình khi chờ / đổi model.
    Lớp con viết `_payload(model, *args)`; có thể mở rộng `_relax(exc)` để bỏ một tùy chọn model không nhận.
    """

    timeout = TRANSLATE_TIMEOUT_SECONDS
    gap_seconds = REQUEST_GAP_SECONDS
    task = 'translate'

    def __init__(self, key, *, model=None, remember=False, on_status=None):
        if not key:
            raise GeminiError('Chưa nhập Gemini API Key. Vào Hệ thống → Cài đặt để nhập key.', kind='auth')
        self.key = key
        self.model = model or gm.TASK_DEFAULTS[self.task]
        self.configured_model = self.model
        self.remember = remember
        self.on_status = on_status
        self.requests = 0
        self.use_thinking_config = True
        self._last_call = 0.0
        self._probed = False
        if gm.skip_reason(self.model):
            # Vừa bị đánh dấu (không phản hồi / hết lượt): dùng thẳng model khác còn dùng được.
            fallback = gm.pick(cached_models(key), self.task)
            if fallback and not gm.skip_reason(fallback):
                self.model = fallback

    def _status(self, text):
        if self.on_status:
            try:
                self.on_status(text)
            except Exception:
                logger.exception('gemini status callback failed')

    def _wait_gap(self):
        gap = self.gap_seconds - (time.monotonic() - self._last_call)
        if self._last_call and gap > 0:
            time.sleep(gap)

    def _payload(self, model, *args):
        raise NotImplementedError

    def _generation_config(self, model, config):
        thinking = thinking_config(model) if self.use_thinking_config else None
        if thinking:
            config['thinkingConfig'] = thinking
        return config

    def _generate(self, model, *args):
        payload = self._payload(model, *args)
        self._wait_gap()
        try:
            body = _request('POST', f'{API_ROOT}/models/{model}:generateContent', self.key, payload, timeout=self.timeout)
            return _response_text(body)
        finally:
            self._last_call = time.monotonic()
            self.requests += 1

    def _relax(self, exc):
        """Model không nhận một tùy chọn → bỏ tùy chọn đó, trả True để gửi lại."""
        if exc.kind == 'thinking' and self.use_thinking_config:
            self.use_thinking_config = False
            return True
        return False

    def _call_model(self, model, *args):
        network_attempt = 0
        quota_attempt = 0
        while True:
            try:
                return self._generate(model, *args)
            except GeminiError as exc:
                if self._relax(exc):
                    continue
                if exc.kind == 'quota' and quota_attempt < QUOTA_RETRIES:
                    wait = min(MAX_QUOTA_WAIT_SECONDS, max(1.0, exc.retry_after or 20.0 * (quota_attempt + 1)))
                    self._status(f'Chờ hạn mức phút của Gemini ({round(wait)} giây)…')
                    time.sleep(wait)
                    quota_attempt += 1
                    continue
                if exc.kind == 'network' and network_attempt < len(RETRY_WAIT_SECONDS):
                    time.sleep(RETRY_WAIT_SECONDS[network_attempt])
                    network_attempt += 1
                    continue
                raise

    def _replacement(self, error, tried):
        try:
            names = list_models(self.key, refresh=True)
        except GeminiError as exc:
            logger.warning('gemini list models failed: %s', exc)
            names = cached_models(self.key)
        candidates = [error.suggested] if error.suggested and gm.is_usable_name(error.suggested) else []
        candidates += gm.order_for_task(names, self.task)
        fresh = [name for name in dict.fromkeys(candidates) if name and name not in tried]
        return next((name for name in fresh if not gm.skip_reason(name)), '')

    def _switch(self, model, exc, tried):
        """Đánh dấu model lỗi, trả model thay thế (hoặc '')."""
        gm.mark(model, SKIP_STATUS[exc.kind])
        tried.append(model)
        replacement = self._replacement(exc, tried) if len(tried) <= MAX_MODEL_SWITCHES else ''
        if replacement:
            logger.warning('gemini %s model %s %s, switching to %s', self.task, model, exc.kind, replacement)
            self._status(f'Model {gm.label(model)} {SWITCH_REASONS[exc.kind]} — chuyển sang {gm.label(replacement)}')
        return replacement

    def _adopt(self, model, tried):
        if model == self.model:
            return
        self.model = model
        # Chỉ lưu khi model chọn tay bị Google ngừng hẳn (chậm / hết lượt là tạm thời, đánh dấu cache là đủ).
        if self.remember and any(gm.skip_reason(name) == 'retired' for name in tried):
            remember_model(model, self.task)

    def _probe(self):
        """Trước request thật đầu tiên: model chưa chạy được trong 6 giờ → gửi thử một câu (≤ 20 giây).

        Model treo / hết lượt thì biết ngay (thay vì chờ hết thời gian của cả lô dịch / trang OCR).
        Lỗi khác (mạng, …) bỏ qua để request thật báo đúng lỗi.
        """
        self._probed = True
        tried = []
        model = self.model
        for _attempt in range(MAX_MODEL_SWITCHES + 1):
            if gm.is_ok(model):
                break
            try:
                ping_model(self.key, model)
            except GeminiError as exc:
                if exc.kind == 'auth':
                    raise
                if exc.kind not in SKIP_STATUS:
                    break
                replacement = self._switch(model, exc, tried)
                if not replacement:
                    break
                model = replacement
                continue
            except Exception as exc:
                logger.warning('gemini probe failed: %s', exc)
                break
            gm.mark_ok(model)
            break
        self._adopt(model, tried)

    def _call(self, *args):
        if not self._probed:
            self._probe()
        tried = []
        model = self.model
        while True:
            try:
                result = self._call_model(model, *args)
            except GeminiError as exc:
                if exc.kind not in SKIP_STATUS:
                    raise
                replacement = self._switch(model, exc, tried)
                if not replacement:
                    names = ', '.join(gm.label(name) for name in tried)
                    if exc.kind == 'quota_day':
                        raise GeminiError(
                            f'Đã hết lượt Gemini miễn phí hôm nay cho {TASK_LABELS[self.task]} ({names}). '
                            f'Hạn mức đặt lại lúc {reset_time_label()} giờ Việt Nam — hoặc nâng cấp gói trả phí ở Google AI Studio.',
                            kind='quota_day',
                        ) from None
                    if exc.kind == 'slow':
                        raise GeminiError(
                            f'Gemini không phản hồi (đã thử {names}). Google có thể đang quá tải — thử lại sau ít phút, '
                            'hoặc vào Hệ thống → Cài đặt, bấm Kiểm tra key.',
                            kind='slow',
                        ) from None
                    raise GeminiError(
                        f'Model {tried[0]} không còn hỗ trợ và không tìm được model thay thế. '
                        'Vào Hệ thống → Cài đặt, bấm Kiểm tra key để chọn model khác.',
                        kind='model',
                    ) from None
                model = replacement
                continue
            gm.mark_ok(model)
            self._adopt(model, tried)
            return result


class Translator(ModelCaller):
    """Dịch nhiều đoạn qua Gemini. `on_progress(done, total)` gọi sau mỗi lô."""

    task = 'translate'

    def __init__(self, key, *, target='vi', source='auto', model=None, on_progress=None, remember=False, on_status=None):
        super().__init__(key, model=model, remember=remember, on_status=on_status)
        if target not in LANGUAGES or target == 'auto':
            raise GeminiError('Chọn ngôn ngữ đích.')
        if source not in LANGUAGES:
            source = 'auto'
        self.target = target
        self.source = source
        self.on_progress = on_progress

    @classmethod
    def from_settings(cls, **kwargs):
        row = get_settings()
        return cls(api_key(row), model=model_for(row, 'translate'), remember=True, **kwargs)

    def system_prompt(self):
        target = LANGUAGES[self.target]
        source_line = ''
        if self.source != 'auto':
            source_line = f'Văn bản gốc viết bằng {LANGUAGES[self.source].lower()}.\n'
        return SYSTEM_PROMPT.format(target=target, target_lower=target.lower(), source_line=source_line)

    def _payload(self, model, texts):
        config = self._generation_config(model, {
            'temperature': 0.2,
            'responseMimeType': 'application/json',
            'responseSchema': {'type': 'ARRAY', 'items': {'type': 'STRING'}},
        })
        return {
            'systemInstruction': {'parts': [{'text': self.system_prompt()}]},
            'contents': [{'role': 'user', 'parts': [{'text': json.dumps(texts, ensure_ascii=False)}]}],
            'generationConfig': config,
        }

    def _translate_batch(self, texts):
        raw = self._call(texts)
        try:
            result = json.loads(raw)
        except ValueError:
            result = None
        if isinstance(result, list) and len(result) == len(texts):
            return [str(item) if item is not None else original for item, original in zip(result, texts)]
        if len(texts) == 1:
            # Model trả chữ thường thay vì mảng: dùng nguyên câu trả lời.
            text = raw.strip()
            if isinstance(result, list) and result:
                text = str(result[0])
            return [text or texts[0]]
        # Sai số phần tử: chia đôi lô rồi dịch lại.
        middle = len(texts) // 2
        return self._translate_batch(texts[:middle]) + self._translate_batch(texts[middle:])

    def translate_many(self, texts):
        """Trả về danh sách bản dịch cùng độ dài. Đoạn trùng chỉ dịch một lần; đoạn không có chữ giữ nguyên."""
        texts = [str(text or '') for text in texts]
        unique = list(dict.fromkeys(text.strip() for text in texts if has_letters(text)))
        translated = {}
        total = len(unique)
        done = 0
        if self.on_progress:
            self.on_progress(0, total)
        for batch in _batches(unique):
            for original, result in zip(batch, self._translate_batch(batch)):
                translated[original] = result.strip() or original
            done += len(batch)
            if self.on_progress:
                self.on_progress(done, total)
        return [translated.get(text.strip(), text) if has_letters(text) else text for text in texts]
