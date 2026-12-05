"""Lưu tạm của Trợ lý tra cứu trong cache (Redis), theo từng người — không ghi bảng nghiệp vụ nào.

- Hội thoại gửi Gemini (`conv`): nội dung model trả về giữ NGUYÊN (kèm thoughtSignature — Gemini 3 bắt buộc
  gửi lại khi gọi hàm). Trình duyệt chỉ gửi câu hỏi mới, không gửi lịch sử → không giả được lượt model / kết quả hàm.
- Bản hiển thị (`ui`): câu hỏi, câu trả lời, bảng (50 dòng đầu) để mở lại drawer vẫn thấy.
- Kết quả bảng đầy đủ (`res`) cho nút Xuất Excel / PDF: đọc lại từ cache, không chạy lại truy vấn.
- Giới hạn: số câu / người / ngày, một câu đang chạy / người, số request Gemini / ngày cho trợ lý.
"""
import uuid

from django.core.cache import cache
from django.utils import timezone

TTL_SECONDS = 24 * 60 * 60
MAX_HISTORY_TURNS = 6
MAX_UI_MESSAGES = 30
UI_TABLE_ROWS = 50
BUSY_SECONDS = 180


def new_id():
    return uuid.uuid4().hex


def _get(key, default=None):
    try:
        value = cache.get(key)
    except Exception:
        return default
    return default if value is None else value


def _set(key, value, ttl=TTL_SECONDS):
    try:
        cache.set(key, value, ttl)
    except Exception:
        pass


def _delete(*keys):
    try:
        cache.delete_many(list(keys))
    except Exception:
        pass


# ---------- Hội thoại ----------

def _conv_key(user_id, cid):
    return f'assistant:conv:{user_id}:{cid}'


def _ui_key(user_id, cid):
    return f'assistant:ui:{user_id}:{cid}'


def _last_key(user_id):
    return f'assistant:last:{user_id}'


def load_conversation(user_id, cid):
    """{'model', 'contents', 'qa': [[câu hỏi, câu trả lời], …]}"""
    return _get(_conv_key(user_id, cid), {}) or {}


def _turn_starts(contents):
    """Vị trí các lượt hỏi của người dùng (content role user có text, không phải functionResponse)."""
    return [
        i for i, c in enumerate(contents)
        if c.get('role') == 'user' and any('text' in p for p in c.get('parts') or [])
    ]


def save_conversation(user_id, cid, *, model, contents, qa):
    starts = _turn_starts(contents)
    if len(starts) > MAX_HISTORY_TURNS:
        contents = contents[starts[-MAX_HISTORY_TURNS]:]
    _set(_conv_key(user_id, cid), {'model': model, 'contents': contents, 'qa': qa[-MAX_HISTORY_TURNS:]})
    _set(_last_key(user_id), cid)


def forget_conversation(user_id, cid):
    """Xóa lịch sử gửi Gemini của một hội thoại (bot tra tài liệu bắt đầu phiên mới) — không đụng drawer web."""
    _delete(_conv_key(user_id, cid))


def text_history(conversation):
    """Lịch sử chỉ gồm chữ (khi đổi model giữa chừng: chữ ký suy luận của model cũ không dùng được)."""
    contents = []
    for question, answer in conversation.get('qa') or []:
        contents.append({'role': 'user', 'parts': [{'text': question}]})
        contents.append({'role': 'model', 'parts': [{'text': answer or '…'}]})
    return contents


def load_ui(user_id, cid):
    return _get(_ui_key(user_id, cid), {'messages': []}) or {'messages': []}


def append_ui(user_id, cid, *messages):
    ui = load_ui(user_id, cid)
    ui['messages'] = (ui.get('messages') or []) + list(messages)
    ui['messages'] = ui['messages'][-MAX_UI_MESSAGES:]
    ui['updated'] = timezone.now().isoformat()
    _set(_ui_key(user_id, cid), ui)
    _set(_last_key(user_id), cid)


def last_conversation_id(user_id):
    return _get(_last_key(user_id), '') or ''


def clear_conversation(user_id, cid):
    _delete(_conv_key(user_id, cid), _ui_key(user_id, cid), _last_key(user_id))


# ---------- Kết quả bảng ----------

def save_table(user_id, table):
    rid = new_id()
    _set(f'assistant:res:{user_id}:{rid}', {
        'title': table.title, 'columns': table.columns, 'rows': table.rows, 'headline': table.headline,
    })
    return rid


def load_table(user_id, rid):
    return _get(f'assistant:res:{user_id}:{rid}')


# ---------- Giới hạn ----------

def _day():
    return timezone.localdate().isoformat()


def questions_today(user_id):
    return int(_get(f'assistant:uq:{user_id}:{_day()}', 0) or 0)


def count_question(user_id):
    key = f'assistant:uq:{user_id}:{_day()}'
    try:
        if not cache.add(key, 1, 2 * TTL_SECONDS):
            cache.incr(key)
    except Exception:
        pass


def acquire_busy(user_id, job_id):
    """True = đã giữ chỗ, False = câu trước còn chạy, None = cache không ghi được.

    django-redis đặt IGNORE_EXCEPTIONS nên Redis hỏng thì `add` trả None (không raise): trước đây bị hiểu là
    "đang bận" → 409 mọi câu hỏi, dù không có câu nào đang chạy.
    """
    try:
        added = cache.add(f'assistant:busy:{user_id}', job_id, BUSY_SECONDS)
    except Exception:
        return None
    return None if added is None else bool(added)


def release_busy(user_id):
    _delete(f'assistant:busy:{user_id}')


def _budget_key():
    from app.services import gemini_models as gm

    return f'assistant:requests:{gm.quota_day()}'


def requests_today():
    """Request Gemini của trợ lý hôm nay (ngày tính hạn mức của Google — giờ Thái Bình Dương)."""
    return int(_get(_budget_key(), 0) or 0)


def count_request():
    key = _budget_key()
    try:
        if not cache.add(key, 1, 2 * TTL_SECONDS):
            cache.incr(key)
    except Exception:
        pass


# ---------- Việc nền ----------

def _job_key(job_id):
    return f'assistant:job:{job_id}'


def save_job(job_id, data):
    _set(_job_key(job_id), data, 60 * 60)


def load_job(job_id):
    return _get(_job_key(job_id))


def update_job(job_id, **fields):
    job = load_job(job_id) or {}
    job.update(fields)
    save_job(job_id, job)
    return job


def request_cancel(job_id):
    _set(f'assistant:cancel:{job_id}', 1, 60 * 60)


def is_cancelled(job_id):
    return bool(_get(f'assistant:cancel:{job_id}'))
