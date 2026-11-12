"""Tab Giám sát của trang Telegram: bot nhận update bằng cách nào, tin gửi 7 ngày, lỗi gần đây + cách xử lý,
nhân viên kỹ thuật chưa liên kết. Chỉ đọc."""
from __future__ import annotations

import logging
from datetime import timedelta

from django.core.cache import cache
from django.db.models import Count
from django.db.models.functions import TruncDate
from django.utils import timezone

from app.models import TelegramMessageLog, User

logger = logging.getLogger(__name__)

LAST_UPDATE_KEY = 'tg:last_update'
DAYS = 7
# Câu báo lỗi của Telegram / của app → việc cần làm (so khớp chữ thường).
HINTS = (
    ('bot was blocked', 'Nhân viên đã chặn bot: nhờ họ mở bot, bỏ chặn rồi bấm Bắt đầu (Start).'),
    ('chat not found', 'Nhân viên chưa bấm Bắt đầu (Start) với bot hiện tại: gửi lại link Liên kết Telegram ở trang Nhân viên.'),
    ("can't initiate conversation", 'Nhân viên chưa bấm Bắt đầu (Start) với bot hiện tại: gửi lại link Liên kết Telegram.'),
    ('user is deactivated', 'Tài khoản Telegram của nhân viên đã bị xóa: liên kết lại bằng tài khoản mới.'),
    ('unauthorized', 'Token bot sai hoặc đã bị thu hồi: kiểm tra token ở tab Kết nối bot.'),
    ('chưa liên kết telegram', 'Nhân viên chưa liên kết Telegram: liên kết ở trang Nhân viên.'),
    ('không còn hoạt động', 'Tài khoản đã ngừng hoặc nghỉ việc: không cần xử lý.'),
    ('timed out', 'Mạng tới Telegram chậm hoặc mất: tin không tự gửi lại, kiểm tra mạng máy chủ.'),
    ('connection reset', 'Mạng tới Telegram bị ngắt giữa chừng: tin không tự gửi lại, kiểm tra mạng / proxy máy chủ.'),
    ('connection refused', 'Không kết nối được tới Telegram: kiểm tra mạng / proxy máy chủ (OUTBOUND_PROXY).'),
    ('name or service not known', 'Máy chủ không phân giải được tên miền Telegram: kiểm tra DNS / mạng.'),
    ('502', 'Telegram tạm lỗi: thử lại sau ít phút.'),
    ('too many requests', 'Gửi quá nhanh, Telegram tạm chặn: chờ vài phút.'),
)
TECH_DEPARTMENTS = {'kỹ thuật', 'đội ngoài'}


def mark_update_received():
    try:
        cache.set(LAST_UPDATE_KEY, timezone.now().isoformat(), 7 * 24 * 3600)
    except Exception:
        pass


def hint_for(detail):
    text = (detail or '').casefold()
    for needle, hint in HINTS:
        if needle in text:
            return hint
    return ''


def _receive_mode(row, token):
    from app.services.telegram_actions import webhook_info
    from app.services.telegram_service import _poller_alive

    webhook = None
    error = ''
    if token:
        try:
            webhook = webhook_info(row)
        except Exception as exc:
            error = str(exc)[:200]
    poller = _poller_alive()
    if webhook and webhook.get('url'):
        mode = 'webhook'
    elif poller:
        mode = 'poller'
    else:
        mode = 'tick'
    return {
        'mode': mode,
        'poller_alive': poller,
        'webhook_url': (webhook or {}).get('url', ''),
        'webhook_active': bool((webhook or {}).get('active')),
        'webhook_expected_url': (webhook or {}).get('expected_url', ''),
        'pending_update_count': (webhook or {}).get('pending_update_count', 0),
        'last_error_message': (webhook or {}).get('last_error_message', ''),
        'last_error_at': (webhook or {}).get('last_error_at'),
        'telegram_error': error,
        'last_update_at': cache.get(LAST_UPDATE_KEY),
    }


def _daily(now):
    tz = timezone.get_current_timezone()
    today = timezone.localdate(now)
    days = [today - timedelta(days=offset) for offset in range(DAYS - 1, -1, -1)]
    buckets = {day: {'date': day.isoformat(), 'sent': 0, 'failed': 0, 'skipped': 0} for day in days}
    rows = (
        TelegramMessageLog.objects.filter(created_at__gte=now - timedelta(days=DAYS))
        .annotate(day=TruncDate('created_at', tzinfo=tz))
        .values('day', 'status')
        .annotate(n=Count('id'))
    )
    for item in rows:
        bucket = buckets.get(item['day'])
        if bucket is not None and item['status'] in bucket:
            bucket[item['status']] += item['n']
    return [buckets[day] for day in days]


def _by_kind(now):
    labels = dict(TelegramMessageLog.KIND_CHOICES)
    result = {}
    for item in (
        TelegramMessageLog.objects.filter(created_at__gte=now - timedelta(hours=24))
        .values('kind', 'status').annotate(n=Count('id'))
    ):
        row = result.setdefault(item['kind'], {
            'kind': item['kind'], 'label': labels.get(item['kind'], item['kind']), 'sent': 0, 'failed': 0, 'skipped': 0,
        })
        if item['status'] in row:
            row[item['status']] += item['n']
    return sorted(result.values(), key=lambda row: -(row['sent'] + row['failed'] + row['skipped']))


def _failures():
    labels = dict(TelegramMessageLog.KIND_CHOICES)
    return [
        {
            'id': item.id,
            'recipient_name': item.recipient_name,
            'kind_label': labels.get(item.kind, item.kind),
            'detail': item.detail,
            'hint': hint_for(item.detail),
            'created_at': item.created_at.isoformat(),
        }
        for item in TelegramMessageLog.objects.filter(status=TelegramMessageLog.STATUS_FAILED).order_by('-id')[:8]
    ]


def _staff_links():
    """Mỗi người một dòng = hồ sơ nhân viên (role technician + mã NV), như trang Nhân viên.

    Không đếm tài khoản đăng nhập riêng (một người có cả hai bản ghi từng hiện hai lần).
    Đã liên kết = hồ sơ hoặc tài khoản đăng nhập trỏ tới hồ sơ (`staff_profile`) có Telegram.
    """
    from app.constants import UserRole

    profiles = [
        user for user in User.objects.filter(status='active', is_terminated=False, role=UserRole.TECHNICIAN)
        .exclude(department__isnull=True).exclude(employee_code__isnull=True).exclude(employee_code__exact='')
        .only('id', 'full_name', 'username', 'department', 'telegram_chat_id', 'employee_code')
        if ' '.join((user.department or '').split()).casefold() in TECH_DEPARTMENTS
        and (user.employee_code or '').strip()
    ]
    via_account = set(
        User.objects.filter(staff_profile_id__in=[user.id for user in profiles], telegram_chat_id__isnull=False)
        .values_list('staff_profile_id', flat=True)
    )
    staff = profiles
    unlinked = sorted(
        (user.full_name or user.username for user in staff if not user.telegram_chat_id and user.id not in via_account),
        key=str.casefold,
    )
    return {'total': len(staff), 'linked': len(staff) - len(unlinked), 'unlinked': unlinked[:40],
            'unlinked_count': len(unlinked)}


def _pending_watch():
    from app.services.telegram_watch import _tables_ready

    if not _tables_ready():
        return None
    from app.models import TelegramWatchEvent
    return TelegramWatchEvent.objects.filter(dispatched_at__isnull=True).count()


def build_health():
    from app.services.telegram_service import bot_token, get_settings

    row = get_settings()
    token = bot_token(row)
    now = timezone.now()
    daily = _daily(now)
    return {
        'bot': {
            'token_set': bool(token),
            'ok': row.bot_ok,
            'username': row.bot_username or '',
            'checked_at': row.bot_checked_at.isoformat() if row.bot_checked_at else None,
            'is_active': row.is_active,
            'next_run': row.next_run.isoformat() if row.next_run else None,
            'last_run': row.last_run.isoformat() if row.last_run else None,
        },
        'receive': _receive_mode(row, token),
        'daily': daily,
        'today': daily[-1] if daily else {'sent': 0, 'failed': 0, 'skipped': 0},
        'by_kind_24h': _by_kind(now),
        'failures': _failures(),
        'staff': _staff_links(),
        'pending_watch': _pending_watch(),
    }
