"""Tự dọn tin Telegram khi việc hoàn thành (người dùng chốt 2026-11-26, Đợt 1).

Ghi lại tin nào gắn với việc nào (`TelegramSentMessage`), rồi dọn khi phiếu nguồn sang trạng thái xong
(cùng mốc với chuông `<loại>_completed`: `signals_bell.DONE_STATUSES`; dự án = Nghiệm thu / Đóng).

Tin được ghi:
- thẻ việc (tin theo giờ, gửi ngay, đổi lịch) gửi người phụ trách + người thực hiện — KHÔNG ghi tin tóm tắt
  nhiều việc và tin «rút khỏi phân công» (bằng chứng đã báo);
- tin phiên 📷 Ảnh / 📝 Ghi chú của bot;
- ảnh / ghi chú nhân viên gửi mà máy chủ ĐÃ LƯU thành công (ảnh chưa lưu không bao giờ bị xóa);
- tin tạm (`junk`): trả lời lượt bấm quá hạn, tin «👍 Có mặt» đã bấm, «Tiếp theo?» sau khi xong việc.

Cách dọn (`run_due`, chạy trong telegram-poller + telegram_tick):
- tin < 47 giờ (Telegram chỉ cho xóa trong 48 giờ) → `deleteMessage`;
- quá hạn xóa / xóa lỗi / chế độ «Chỉ đánh dấu» → thẻ việc sửa thành «✅ … đã hoàn thành dd/mm HH:MM» và bỏ nút,
  tin phiên chỉ bỏ nút, ảnh / ghi chú của nhân viên giữ nguyên (bot không sửa được tin của người khác).
- Xác nhận bằng nút Telegram → chờ `TELEGRAM_DELAY` 60 giây (người bấm kịp thấy «✅ Đã xác nhận»);
  xác nhận trên web → dọn ngay ở vòng kế tiếp.
- Riêng tin của người phụ trách có nút 📷 (`lead_card`, tin phiên, ảnh / ghi chú đã lưu) chờ `HOLD_SECONDS`
  = 120 phút (`telegram_photos.DONE_GRACE_MINUTES`): trong khoảng đó họ còn gửi ảnh Hoàn thành từ nút 📷 trên
  thẻ; tin ghi thêm trong lúc chờ (`register`) theo cùng giờ dọn của việc.
- Mở lại phiếu trước khi dọn → hủy lệnh dọn.

Không bao giờ raise ra luồng lưu phiếu / gửi tin. Bảng đọc qua `tables_ready()` (worker chạy code mới trước migrate).
"""
from __future__ import annotations

import contextvars
import logging
import re
import time
from contextlib import contextmanager
from datetime import timedelta

from django.core.cache import cache
from django.db import connection, transaction
from django.utils import timezone

from app.services.telegram_photos import DONE_GRACE_MINUTES

logger = logging.getLogger(__name__)

KINDS = ('incident', 'repair', 'maintenance', 'construction', 'project')
TELEGRAM_DELAY = 60
# Tin của người phụ trách (thẻ có nút 📷, phiên ảnh, ảnh đã lưu) chờ hết giờ gửi ảnh Hoàn thành.
HOLD_SECONDS = DONE_GRACE_MINUTES * 60
JUNK_DELAY = 60
# Telegram cho xóa tin trong 48 giờ; chừa 1 giờ cho tin chờ dọn / thử lại.
DELETE_WINDOW = timedelta(hours=47)
MAX_ATTEMPTS = 3
RETRY_AFTER = timedelta(minutes=2)
BATCH = 30
LOCK_KEY = 'tg:cleanup:run'
LOCK_TTL = 120
KEEP_FINISHED = timedelta(days=7)
KEEP_ACTIVE = timedelta(days=90)
GONE_MARKERS = (
    'message to delete not found', 'message to edit not found', 'message_id_invalid',
    'message not found', 'chat not found', 'bot was blocked', 'user is deactivated',
)

_via_telegram = contextvars.ContextVar('tg_cleanup_via_telegram', default=False)
_tables = {'at': 0.0, 'ok': False}


def tables_ready():
    now = time.monotonic()
    if _tables['ok'] or now - _tables['at'] < 60:
        return _tables['ok']
    _tables['at'] = now
    try:
        names = set(connection.introspection.table_names())
    except Exception:
        return False
    _tables['ok'] = {'telegram_sent_messages', 'telegram_cleanup_settings'} <= names
    return _tables['ok']


def get_settings():
    """Cài đặt (tạo mặc định: bật, cả 5 loại, xóa, xóa ảnh đã lưu). None khi bảng chưa có."""
    if not tables_ready():
        return None
    from app.models import TelegramCleanupSettings
    try:
        row, _ = TelegramCleanupSettings.objects.get_or_create(pk=1, defaults={'kinds': list(KINDS)})
    except Exception:
        logger.warning('telegram cleanup settings unavailable', exc_info=True)
        return None
    return row


def settings_payload(row=None):
    row = row or get_settings()
    if row is None:
        return None
    return {
        'is_active': bool(row.is_active),
        'kinds': [kind for kind in (row.kinds or []) if kind in KINDS],
        'mode': row.mode,
        'delete_user_media': bool(row.delete_user_media),
    }


def apply_settings(data):
    from app.models import TelegramCleanupSettings

    row = get_settings()
    if row is None:
        raise ValueError('Chưa cập nhật CSDL (migrate) cho phần dọn tin.')
    if 'is_active' in data:
        row.is_active = bool(data.get('is_active'))
    if 'kinds' in data:
        kinds = data.get('kinds') or []
        if not isinstance(kinds, list):
            raise ValueError('Loại việc không hợp lệ.')
        row.kinds = [kind for kind in KINDS if kind in kinds]
    if 'mode' in data:
        mode = data.get('mode')
        if mode not in dict(TelegramCleanupSettings.MODE_CHOICES):
            raise ValueError('Cách dọn không hợp lệ.')
        row.mode = mode
    if 'delete_user_media' in data:
        row.delete_user_media = bool(data.get('delete_user_media'))
    row.save()
    return row


# ---------------------------------------------------------------- ghi tin

def message_id_of(body):
    """message_id từ kết quả sendMessage (test mock trả MagicMock → None)."""
    if not isinstance(body, dict):
        return None
    value = (body.get('result') or {}).get('message_id') if isinstance(body.get('result'), dict) else None
    return value if isinstance(value, int) and not isinstance(value, bool) else None


def project_of_task(task_id):
    from app.models import ProjectTask
    try:
        return ProjectTask.objects.filter(pk=task_id).values_list('project_id', flat=True).first()
    except Exception:
        return None


def _is_zalo(chat_id):
    return isinstance(chat_id, str) and chat_id.startswith('zl:')


def register(chat_id, message_id, *, purpose, source_type='', source_id=None, user=None, due_in=None):
    """Ghi một tin để dọn sau. Không raise. Chat ảo Zalo (`zl:…`): Zalo không xóa / sửa được tin → bỏ qua."""
    if not chat_id or not isinstance(message_id, int) or _is_zalo(chat_id) or not tables_ready():
        return None
    from app.models import TelegramSentMessage
    now = timezone.now()
    if due_in is None and source_type and source_id:
        # Việc đã xong, đang chờ dọn (vd. ảnh Hoàn thành gửi trong 120 phút sau): dọn cùng lượt.
        pending = _pending_due(source_type, source_id)
        if pending is not None:
            due_in = max(0, int((pending - now).total_seconds()))
    try:
        row, _ = TelegramSentMessage.objects.update_or_create(
            chat_id=int(chat_id), message_id=int(message_id),
            defaults={
                'purpose': purpose,
                'source_type': source_type or '',
                'source_id': source_id,
                'user': user if getattr(user, 'pk', None) else None,
                'sent_at': now,
                'state': TelegramSentMessage.STATE_DUE if due_in is not None else TelegramSentMessage.STATE_ACTIVE,
                'due_at': now + timedelta(seconds=due_in) if due_in is not None else None,
                'attempts': 0,
                'error': '',
                'done_at': None,
            },
        )
        return row
    except Exception:
        logger.warning('telegram cleanup register failed', exc_info=True)
        return None


def _pending_due(source_type, source_id):
    from django.db.models import Max
    from app.models import TelegramSentMessage
    try:
        return TelegramSentMessage.objects.filter(
            source_type=source_type, source_id=source_id, state=TelegramSentMessage.STATE_DUE,
        ).exclude(purpose=TelegramSentMessage.PURPOSE_JUNK).aggregate(at=Max('due_at'))['at']
    except Exception:
        return None


def register_card(chat_id, body, *, kind, source_id, user=None, with_buttons=False):
    """Thẻ việc vừa gửi. Dự án: thẻ theo Công việc → gom theo dự án (dọn khi dự án nghiệm thu / đóng)."""
    message_id = message_id_of(body)
    if message_id is None or kind not in KINDS or not source_id:
        return None
    if kind == 'project':
        source_id = project_of_task(source_id)
        if not source_id:
            return None
    from app.models import TelegramSentMessage
    purpose = TelegramSentMessage.PURPOSE_LEAD_CARD if with_buttons else TelegramSentMessage.PURPOSE_CARD
    return register(chat_id, message_id, purpose=purpose, source_type=kind, source_id=source_id, user=user)


def schedule_junk(chat_id, message_id, *, user=None, seconds=JUNK_DELAY, source_type='', source_id=None):
    """Tin tạm: xóa sau `seconds` giây (không phụ thuộc công tắc theo loại việc)."""
    from app.models import TelegramSentMessage
    return register(chat_id, message_id, purpose=TelegramSentMessage.PURPOSE_JUNK,
                    source_type=source_type, source_id=source_id, user=user, due_in=max(0, int(seconds)))


def forget(chat_id, message_id):
    """Tin đã đổi vai (vd. «Tiếp theo?» thành bảng chọn người đi): bỏ lệnh dọn."""
    if not chat_id or not message_id or _is_zalo(chat_id) or not tables_ready():
        return
    from app.models import TelegramSentMessage
    try:
        TelegramSentMessage.objects.filter(chat_id=chat_id, message_id=message_id).delete()
    except Exception:
        logger.warning('telegram cleanup forget failed', exc_info=True)


# ---------------------------------------------------------------- khi việc xong / mở lại

@contextmanager
def via_telegram():
    """Đang xử lý nút bấm Telegram: việc xong thì chờ TELEGRAM_DELAY giây mới dọn."""
    token = _via_telegram.set(True)
    try:
        yield
    finally:
        _via_telegram.reset(token)


def source_done(kind, source_id):
    """Phiếu vừa sang trạng thái xong (gọi trong signal). Đặt lịch dọn sau khi commit."""
    if kind not in KINDS or not source_id or not tables_ready():
        return
    delay = TELEGRAM_DELAY if _via_telegram.get() else 0

    def _run():
        try:
            _mark_due(kind, source_id, delay)
        except Exception:
            logger.warning('telegram cleanup mark failed %s#%s', kind, source_id, exc_info=True)

    transaction.on_commit(_run)


def _mark_due(kind, source_id, delay):
    from app.models import TelegramCleanupSettings, TelegramSentMessage

    row = get_settings()
    if row is None or not row.is_active or kind not in (row.kinds or []):
        return 0
    now = timezone.now()
    qs = TelegramSentMessage.objects.filter(
        source_type=kind, source_id=source_id, state=TelegramSentMessage.STATE_ACTIVE,
    )
    media = (TelegramSentMessage.PURPOSE_USER_PHOTO, TelegramSentMessage.PURPOSE_USER_NOTE)
    if not row.delete_user_media or row.mode == TelegramCleanupSettings.MODE_MARK:
        qs.filter(purpose__in=media).update(state=TelegramSentMessage.STATE_KEPT, closed_at=now, done_at=now)
    held = (TelegramSentMessage.PURPOSE_LEAD_CARD, TelegramSentMessage.PURPOSE_SESSION) + media
    count = qs.filter(purpose__in=held).update(
        state=TelegramSentMessage.STATE_DUE, due_at=now + timedelta(seconds=max(delay, HOLD_SECONDS)), closed_at=now,
    )
    return count + qs.update(state=TelegramSentMessage.STATE_DUE, due_at=now + timedelta(seconds=delay), closed_at=now)


def source_reopened(kind, source_id):
    """Phiếu mở lại trước khi dọn: tin chưa xử lý trở lại bình thường."""
    if kind not in KINDS or not source_id or not tables_ready():
        return
    from app.models import TelegramSentMessage

    def _run():
        try:
            TelegramSentMessage.objects.filter(
                source_type=kind, source_id=source_id, state=TelegramSentMessage.STATE_DUE,
            ).exclude(purpose=TelegramSentMessage.PURPOSE_JUNK).update(
                state=TelegramSentMessage.STATE_ACTIVE, due_at=None, closed_at=None,
            )
        except Exception:
            logger.warning('telegram cleanup reopen failed', exc_info=True)

    transaction.on_commit(_run)


# ---------------------------------------------------------------- dọn

def _source_label(kind, source_id, cache_map):
    key = (kind, source_id)
    if key in cache_map:
        return cache_map[key]
    from app.services.telegram_service import KIND_ICON, KIND_LABEL
    site = ''
    try:
        from app.models import ConstructionWork, Incident, PersonnelTask, Project, Repair
        if kind == 'maintenance':
            obj = PersonnelTask.objects.select_related('building').filter(pk=source_id).first()
            site = getattr(getattr(obj, 'building', None), 'name', '') or ''
        elif kind == 'incident':
            obj = Incident.objects.select_related('building').filter(pk=source_id).first()
            site = getattr(getattr(obj, 'building', None), 'name', '') or (getattr(obj, 'title', '') or '')
        elif kind == 'repair':
            obj = Repair.objects.filter(pk=source_id).only('building_name').first()
            site = getattr(obj, 'building_name', '') or ''
        elif kind == 'construction':
            obj = ConstructionWork.objects.filter(pk=source_id).only('building_name', 'name').first()
            site = (getattr(obj, 'building_name', '') or '').strip() or (getattr(obj, 'name', '') or '')
        elif kind == 'project':
            obj = Project.objects.filter(pk=source_id).only('name', 'code').first()
            site = getattr(obj, 'name', '') or getattr(obj, 'code', '') or ''
    except Exception:
        site = ''
    label = f'{KIND_ICON.get(kind, "")} {KIND_LABEL.get(kind, "Việc")}'.strip()
    if site:
        label = f'{label} · {site}'
    cache_map[key] = label
    return label


def done_text(kind, source_id, closed_at, cache_map=None):
    label = _source_label(kind, source_id, cache_map if cache_map is not None else {})
    when = timezone.localtime(closed_at or timezone.now()).strftime('%d/%m %H:%M')
    return f'✅ {label} — đã hoàn thành {when}'


def _gone(exc):
    text = str(exc).lower()
    return any(marker in text for marker in GONE_MARKERS)


def _retry_after(exc):
    match = re.search(r'retry after (\d+)', str(exc), re.IGNORECASE)
    return int(match.group(1)) if match else None


def _try_delete(api, token, item):
    try:
        api(token, 'deleteMessage', {'chat_id': item.chat_id, 'message_id': item.message_id}, timeout=10)
        return 'deleted'
    except Exception as exc:
        if _retry_after(exc) is not None or _is_network(exc):
            raise
        if _gone(exc):
            return 'gone'
        logger.info('telegram cleanup delete refused %s: %s', item.pk, exc)
        return None


def _is_network(exc):
    from app.services.telegram_service import TelegramNetworkError
    return isinstance(exc, TelegramNetworkError)


def _try_mark(api, token, item, labels):
    """Sửa tin của bot thành «đã hoàn thành» (thẻ việc) hoặc chỉ bỏ nút (tin khác)."""
    from app.models import TelegramSentMessage
    empty = {'inline_keyboard': []}
    try:
        if item.purpose in (TelegramSentMessage.PURPOSE_CARD, TelegramSentMessage.PURPOSE_LEAD_CARD) and item.source_id:
            api(token, 'editMessageText', {
                'chat_id': item.chat_id, 'message_id': item.message_id,
                'text': done_text(item.source_type, item.source_id, item.closed_at, labels),
                'reply_markup': empty,
            }, timeout=10)
        else:
            api(token, 'editMessageReplyMarkup', {
                'chat_id': item.chat_id, 'message_id': item.message_id, 'reply_markup': empty,
            }, timeout=10)
        return 'edited'
    except Exception as exc:
        if _retry_after(exc) is not None or _is_network(exc):
            raise
        if 'not modified' in str(exc).lower():
            return 'edited'
        if _gone(exc):
            return 'gone'
        raise


def _process(api, token, item, settings, labels, now):
    """Trạng thái mới của một tin. Raise = thử lại sau."""
    from app.models import TelegramCleanupSettings, TelegramSentMessage

    media = item.purpose in (TelegramSentMessage.PURPOSE_USER_PHOTO, TelegramSentMessage.PURPOSE_USER_NOTE)
    fresh = now - item.sent_at < DELETE_WINDOW
    wants_delete = (
        item.purpose == TelegramSentMessage.PURPOSE_JUNK
        or settings is None
        or settings.mode != TelegramCleanupSettings.MODE_MARK
    )
    if fresh and wants_delete:
        result = _try_delete(api, token, item)
        if result in ('deleted', 'gone'):
            return TelegramSentMessage.STATE_DELETED
    if media:
        # Bot không sửa được tin của nhân viên: không xóa được thì giữ nguyên.
        return TelegramSentMessage.STATE_KEPT
    result = _try_mark(api, token, item, labels)
    return TelegramSentMessage.STATE_DELETED if result == 'gone' else TelegramSentMessage.STATE_EDITED


def run_due(now=None, limit=BATCH):
    """Dọn các tin đến hạn. Gọi mỗi vòng telegram-poller và telegram_tick (khóa cache chống chạy chồng)."""
    if not tables_ready():
        return {'done': 0, 'reason': 'no_table'}
    from app.models import TelegramSentMessage
    from app.services.telegram_service import bot_token, get_settings as tg_settings, telegram_api

    now = now or timezone.now()
    try:
        if not cache.add(LOCK_KEY, 1, LOCK_TTL):
            return {'done': 0, 'reason': 'locked'}
    except Exception:
        pass
    try:
        _prune(now)
        token = bot_token(tg_settings())
        if not token:
            return {'done': 0, 'reason': 'no_token'}
        items = list(
            TelegramSentMessage.objects.filter(state=TelegramSentMessage.STATE_DUE, due_at__lte=now)
            .order_by('due_at', 'id')[:limit]
        )
        if not items:
            return {'done': 0}
        settings = get_settings()
        labels = {}
        done = failed = 0
        for item in items:
            try:
                state = _process(telegram_api, token, item, settings, labels, now)
            except Exception as exc:
                wait = _retry_after(exc)
                item.attempts += 1
                item.error = str(exc)[:255]
                if wait is not None:
                    item.due_at = now + timedelta(seconds=wait + 1)
                    item.save(update_fields=['attempts', 'error', 'due_at'])
                    break
                if item.attempts >= MAX_ATTEMPTS:
                    item.state = TelegramSentMessage.STATE_FAILED
                    item.done_at = now
                    failed += 1
                else:
                    item.due_at = now + RETRY_AFTER
                item.save(update_fields=['attempts', 'error', 'due_at', 'state', 'done_at'])
                continue
            item.state = state
            item.done_at = now
            item.save(update_fields=['state', 'done_at'])
            done += 1
        return {'done': done, 'failed': failed}
    finally:
        try:
            cache.delete(LOCK_KEY)
        except Exception:
            pass


_last_prune = {'at': 0.0}


def _prune(now):
    if time.monotonic() - _last_prune['at'] < 3600:
        return
    _last_prune['at'] = time.monotonic()
    from app.models import TelegramSentMessage
    try:
        TelegramSentMessage.objects.filter(
            state__in=(TelegramSentMessage.STATE_DELETED, TelegramSentMessage.STATE_EDITED,
                       TelegramSentMessage.STATE_KEPT, TelegramSentMessage.STATE_FAILED),
            done_at__lt=now - KEEP_FINISHED,
        ).delete()
        TelegramSentMessage.objects.filter(
            state=TelegramSentMessage.STATE_ACTIVE, sent_at__lt=now - KEEP_ACTIVE,
        ).delete()
    except Exception:
        logger.warning('telegram cleanup prune failed', exc_info=True)


def summary(days=7):
    """Tab Giám sát: số tin đã dọn / lỗi / đang chờ trong `days` ngày."""
    if not tables_ready():
        return None
    from django.db.models import Count
    from app.models import TelegramSentMessage
    since = timezone.now() - timedelta(days=days)
    counts = dict(
        TelegramSentMessage.objects.filter(done_at__gte=since).values_list('state').annotate(n=Count('id'))
    )
    return {
        'deleted': counts.get(TelegramSentMessage.STATE_DELETED, 0),
        'edited': counts.get(TelegramSentMessage.STATE_EDITED, 0),
        'kept': counts.get(TelegramSentMessage.STATE_KEPT, 0),
        'failed': counts.get(TelegramSentMessage.STATE_FAILED, 0),
        'pending': TelegramSentMessage.objects.filter(state=TelegramSentMessage.STATE_DUE).count(),
        'tracked': TelegramSentMessage.objects.filter(state=TelegramSentMessage.STATE_ACTIVE).count(),
    }


def end_of_today_seconds():
    """Số giây tới 23:59 hôm nay (tin «Tiếp theo?» không ai bấm thì dọn cuối ngày)."""
    local = timezone.localtime()
    end = local.replace(hour=23, minute=59, second=0, microsecond=0)
    return max(60, int((end - local).total_seconds()))


__all__ = [
    'KINDS', 'apply_settings', 'done_text', 'end_of_today_seconds', 'forget', 'get_settings', 'message_id_of',
    'register', 'register_card', 'run_due', 'schedule_junk', 'settings_payload', 'source_done', 'source_reopened',
    'summary', 'tables_ready', 'via_telegram',
]
