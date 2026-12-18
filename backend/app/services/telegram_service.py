"""Gửi việc qua Telegram Bot theo lưới phân công và trang cài đặt Hệ thống."""
from __future__ import annotations

import hashlib
import html
import http.client
import json
import logging
import re
import secrets
import sys
import threading
import urllib.error
import urllib.request
from collections import defaultdict
from datetime import date, datetime, timedelta
from urllib.parse import urlencode

from django.core.cache import cache
from django.db import transaction
from django.utils import timezone

from app.models import (
    ConstructionWorkDailyStaffing,
    PersonnelTaskDailyStaffing,
    ProjectTaskDailyStaffing,
    RepairDailyStaffing,
    TelegramDigestStamp,
    TelegramMessageLog,
    TelegramSettings,
    User,
)
from app.secret_box import decrypt_secret, encrypt_secret

logger = logging.getLogger(__name__)

# Tin tức thì khi lưu lưới gửi ở luồng nền; test (`manage.py test`) gửi ngay để kiểm được kết quả.
RUN_INLINE = len(sys.argv) > 1 and sys.argv[1] == 'test'

SHIFT_LABEL = {'full': 'Cả ngày', 'am': 'Sáng', 'pm': 'Chiều'}
SHIFT_PHRASE = {'full': 'Cả ngày', 'am': 'Ca sáng', 'pm': 'Ca chiều'}
# Thứ tự trong tin tóm tắt: việc buổi sáng trước, việc chỉ phụ trách (không có ca) cuối.
SHIFT_ORDER = {'am': 0, 'full': 1, 'pm': 2, '': 3}
ROLE_LINE = {
    'lead': '⭐ Bạn: Phụ trách',
    'executor': '👷 Bạn: Thực hiện',
    'both': '⭐ Bạn: Phụ trách + thực hiện',
}
WEEKDAY_LABEL = ('Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ nhật')
# Danh sách người trên thẻ việc: quá số này thì ghi «+N người».
TEAM_SHOWN = 6
# Mô tả dài hơn → khối thu gọn của Telegram (bấm để xem hết).
DESCRIPTION_INLINE = 120
KIND_LABEL = {
    'maintenance': 'Bảo trì',
    'incident': 'Sự cố',
    'repair': 'Sửa chữa',
    'construction': 'Hạng mục nhỏ',
    'project': 'Dự án',
}
KIND_ICON = {
    'maintenance': '🔧',
    'incident': '🚨',
    'repair': '🔨',
    'construction': '🏗️',
    'project': '📋',
}
# Gửi ngay khi thêm người / ngày vào lưới, mỗi loại một công tắc (sự cố: incident_immediate, xử lý riêng).
IMMEDIATE_KINDS = ('maintenance', 'repair', 'construction', 'project')
IMMEDIATE_SWITCH = {
    'maintenance': 'maintenance_immediate',
    'repair': 'repair_immediate',
    'construction': 'construction_immediate',
    'project': 'project_immediate',
}
CLOSED_MAINTENANCE = {'completed', 'done', 'cancelled', 'inactive'}
CLOSED_REPAIR = {'completed', 'returned', 'cancelled'}
CLOSED_INCIDENT = {'resolved', 'closed'}
CLOSED_CONSTRUCTION = {'completed', 'cancelled'}
CLOSED_PROJECT = {'accepted', 'closed', 'cancelled'}
LOG_KEEP = 2000
PLAIN_TOKEN = re.compile(r'^\d+:[A-Za-z0-9_-]+$')


def snapshot_staffing(queryset):
    """user_id -> {YYYY-MM-DD: shift}."""
    snap = {}
    for uid, day, shift in queryset.values_list('user_id', 'work_date', 'shift'):
        if not uid or day is None:
            continue
        iso = day.isoformat() if hasattr(day, 'isoformat') else str(day)[:10]
        snap.setdefault(int(uid), {})[iso] = shift or 'full'
    return snap


def queue_staffing_delta(kind, source_id, before, actor_id):
    """Gọi trong transaction lưu lưới. Tin tức thì gửi sau khi commit."""
    if not kind or not source_id:
        return
    # Nguyên nhân rút người (header X-Staffing-Reason của request lưu lưới) — đọc ngay, trước khi request kết thúc
    from app.middleware.current_user import get_staffing_reason
    reason = get_staffing_reason()
    try:
        # Rút người khỏi lưới → bỏ khỏi phiếu OT chưa bắt đầu của việc (không thì «trùng giờ OT» giả)
        from app.services.overtime_sessions import prune_planned_members
        with transaction.atomic():
            prune_planned_members(kind, source_id, reason=reason)
    except Exception:
        logger.exception('ot prune after staffing failed kind=%s id=%s', kind, source_id)

    def _run():
        # Chụp lưới ngay sau commit (lần lưu kế tiếp không lẫn vào), gửi tin ở luồng nền:
        # mỗi tin là một lượt gọi Bot API (~0,5–1 giây), gửi trong request làm nút Lưu chờ vài giây.
        try:
            after = _current_snapshot(kind, source_id)
        except Exception:
            logger.exception('telegram staffing snapshot failed kind=%s id=%s', kind, source_id)
            return
        try:
            from app.services.telegram_watch import record_staffing
            record_staffing(kind, source_id, before, after, actor_id, reason=reason)
        except Exception:
            logger.exception('telegram watch staffing failed kind=%s id=%s', kind, source_id)
        if before == after:
            return
        if RUN_INLINE:
            _notify_staffing_safe(kind, source_id, before, actor_id, reason, after)
        else:
            threading.Thread(
                target=_notify_staffing_thread,
                args=(kind, source_id, before, actor_id, reason, after),
                daemon=False,
                name='telegram-staffing',
            ).start()

    transaction.on_commit(_run)


def _notify_staffing_safe(kind, source_id, before, actor_id, reason, after):
    try:
        notify_staffing_delta(kind, source_id, before, actor_id, reason=reason, after=after)
    except Exception:
        logger.exception('telegram staffing notify failed kind=%s id=%s', kind, source_id)


def _notify_staffing_thread(*args):
    from django.db import close_old_connections, connection

    try:
        _notify_staffing_safe(*args)
    finally:
        close_old_connections()
        connection.close()


def get_settings():
    row, created = TelegramSettings.objects.get_or_create(pk=1)
    if created:
        # Giá trị mặc định send_time là chuỗi '06:30:00' cho tới khi đọc lại từ DB.
        row.refresh_from_db()
    return row


def bot_token(row):
    """Token bot đã giải mã. Vẫn đọc được token cũ lưu dạng thô."""
    raw = (row.bot_token or '').strip()
    if not raw:
        return ''
    plain = decrypt_secret(raw)
    if plain:
        return plain.strip()
    return raw if PLAIN_TOKEN.match(raw) else ''


def compute_next_run(row, now=None):
    now = timezone.localtime(now or timezone.now())
    send = row.send_time or datetime.strptime('06:30', '%H:%M').time()
    candidate = now.replace(hour=send.hour, minute=send.minute, second=0, microsecond=0)
    if candidate <= now:
        candidate += timedelta(days=1)
    return candidate


def refresh_next_run(row, now=None):
    if row.is_active:
        row.next_run = compute_next_run(row, now)
    else:
        row.next_run = None
    row.save(update_fields=['next_run', 'updated_at'])
    return row


def app_base_url(row):
    base = (row.app_base_url or '').strip()
    if not base:
        from app.config import AppConfig
        base = (AppConfig.FRONTEND_URL or '').strip()
    return base.rstrip('/')


class TelegramNetworkError(RuntimeError):
    """Không tới được api.telegram.org (đứt kết nối, hết giờ chờ, DNS). Con của RuntimeError để các chỗ
    đang bắt RuntimeError (ghi nhật ký lỗi gửi, trả 400 cho giao diện) xử lý như lỗi Telegram thường."""


def telegram_api(token, method, payload=None, timeout=20):
    # Chat ảo của người nhận Zalo (`zl:<id>`, services/zalo_bridge.py): chuyển sang bot Zalo.
    from app.services import zalo_bridge
    if zalo_bridge.handles(payload):
        return zalo_bridge.call(method, payload)
    if token == zalo_bridge.TOKEN:
        # Lượt bấm đến từ Zalo (token giả) mà tin gửi tới người nhận Telegram (vd. duyệt OT qua Zalo → báo
        # người phụ trách dùng Telegram): dùng token Telegram thật nếu kênh Telegram đang bật.
        from app.services.messaging import bot_token_for
        token = bot_token_for((payload or {}).get('chat_id'))
    if token == zalo_bridge.TOKEN or not token:
        raise RuntimeError('Bot Telegram chưa có token')
    url = f'https://api.telegram.org/bot{token}/{method}'
    data = json.dumps(payload or {}).encode('utf-8')
    request = urllib.request.Request(
        url,
        data=data,
        headers={'Content-Type': 'application/json'},
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            body = json.loads(response.read().decode('utf-8'))
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode('utf-8', 'replace')
        try:
            parsed = json.loads(raw)
            detail = parsed.get('description') or raw
        except json.JSONDecodeError:
            detail = raw
        raise RuntimeError(detail[:400]) from exc
    except (urllib.error.URLError, OSError, http.client.HTTPException, ValueError) as exc:
        # URLError bọc ConnectionResetError / timeout khi đang mở kết nối; OSError / IncompleteRead khi đang đọc.
        reason = getattr(exc, 'reason', None) or exc
        raise TelegramNetworkError(f'Không kết nối được Telegram ({method}): {reason}'[:400]) from exc
    if not body.get('ok'):
        raise RuntimeError(body.get('description') or 'Telegram từ chối yêu cầu')
    return body


def mask_token(token):
    token = (token or '').strip()
    if not token:
        return ''
    tail = token[-4:] if len(token) >= 4 else token
    return f'••••{tail}'


def settings_payload(row, *, can_edit=True):
    from app.services.messaging import reachable_q

    linked = User.objects.filter(reachable_q(), status='active', is_terminated=False).distinct()
    alert_ids = [int(uid) for uid in (row.alert_user_ids or []) if str(uid).isdigit()]
    return {
        'is_active': row.is_active,
        'bot_username': row.bot_username or '',
        'bot_token_set': bool(bot_token(row)),
        'zalo_ready': _zalo_ready(),
        **_channel_payload(),
        'bot_token_masked': mask_token(bot_token(row)),
        'app_base_url': row.app_base_url or '',
        'send_time': row.send_time.strftime('%H:%M') if row.send_time else '06:30',
        'send_target': row.send_target or TelegramSettings.SEND_TODAY,
        'notify_maintenance': row.notify_maintenance,
        'notify_repair': row.notify_repair,
        'notify_incident': row.notify_incident,
        'notify_construction': row.notify_construction,
        'notify_project': row.notify_project,
        'notify_lead': row.notify_lead,
        'notify_executor': row.notify_executor,
        'incident_immediate': row.incident_immediate,
        'repair_immediate': row.repair_immediate,
        'construction_immediate': row.construction_immediate,
        'maintenance_immediate': row.maintenance_immediate,
        'project_immediate': row.project_immediate,
        'notify_on_change': row.notify_on_change,
        'notify_warehouse': row.notify_warehouse,
        'warehouse_reminder': _warehouse_reminder_enabled(),
        'last_run': row.last_run.isoformat() if row.last_run else None,
        'next_run': row.next_run.isoformat() if row.next_run else None,
        'bot_ok': row.bot_ok,
        'bot_checked_at': row.bot_checked_at.isoformat() if row.bot_checked_at else None,
        'alert_enabled': row.alert_enabled,
        'alert_user_ids': alert_ids,
        'alert_disk_percent': row.alert_disk_percent,
        'linked_count': linked.count(),
        # Quyền Xem chỉ thấy tên người đang nhận; danh sách để chọn (kèm username Telegram) cần quyền Sửa.
        'alert_recipients': [
            user.full_name or user.username
            for user in User.objects.filter(pk__in=alert_ids).order_by('full_name', 'username')
        ],
        'alert_candidates': [
            {
                'id': user.id,
                'name': user.full_name or user.username,
                'username': user.telegram_username or '',
                'role': user.role or '',
            }
            for user in linked.order_by('full_name', 'username')
        ] if can_edit else [],
    }


def _warehouse_reminder_enabled():
    try:
        from app.services.warehouse_notify import reminder_enabled
        return reminder_enabled()
    except Exception:
        return False


def _upcoming_work_date(row):
    if not row.next_run:
        return timezone.localdate()
    day = timezone.localtime(row.next_run).date()
    if (row.send_target or TelegramSettings.SEND_TODAY) == TelegramSettings.SEND_TOMORROW:
        return day + timedelta(days=1)
    return day


def apply_settings(row, data):
    previous_time = row.send_time
    previous_target = row.send_target
    bool_fields = (
        'is_active', 'notify_maintenance', 'notify_repair', 'notify_incident',
        'notify_construction', 'notify_project', 'notify_lead', 'notify_executor',
        'incident_immediate', 'repair_immediate', 'construction_immediate',
        'maintenance_immediate', 'project_immediate',
        'notify_on_change', 'notify_warehouse', 'alert_enabled',
    )
    for field in bool_fields:
        if field in data:
            setattr(row, field, bool(data[field]))
    if 'warehouse_reminder' in data:
        from app.services.warehouse_notify import warehouse_settings
        stock = warehouse_settings()
        if stock is not None:
            stock.reminder_enabled = bool(data['warehouse_reminder'])
            stock.save(update_fields=['reminder_enabled', 'updated_at'])
        elif data['warehouse_reminder']:
            raise ValueError('CSDL chưa cập nhật (migration 0178) — chưa bật được nhắc trả công cụ - dụng cụ')
    if 'alert_user_ids' in data:
        ids = data.get('alert_user_ids') or []
        if not isinstance(ids, list):
            raise ValueError('alert_user_ids phải là danh sách')
        wanted = {int(uid) for uid in ids if str(uid).isdigit()}
        from app.services.messaging import reachable_q

        valid = set(User.objects.filter(
            reachable_q(), pk__in=wanted, status='active', is_terminated=False,
        ).values_list('id', flat=True))
        if wanted - valid:
            raise ValueError('Người nhận cảnh báo phải là nhân viên đang làm việc và đã liên kết Telegram hoặc Zalo')
        row.alert_user_ids = sorted(valid)
    if 'alert_disk_percent' in data and data['alert_disk_percent'] not in (None, ''):
        percent = int(data['alert_disk_percent'])
        if not 50 <= percent <= 99:
            raise ValueError('Ngưỡng ổ đĩa phải từ 50 đến 99%')
        row.alert_disk_percent = percent
    if 'app_base_url' in data:
        row.app_base_url = clean_base_url(data.get('app_base_url'))
    if 'send_target' in data and data['send_target'] in (
        TelegramSettings.SEND_TODAY, TelegramSettings.SEND_TOMORROW,
    ):
        row.send_target = data['send_target']
    if 'send_time' in data and data['send_time']:
        raw = str(data['send_time']).strip()
        parsed = datetime.strptime(raw[:5], '%H:%M').time()
        row.send_time = parsed
    if 'channel_telegram' in data or 'channel_zalo' in data:
        from app.services import messaging

        if 'channel_telegram' in data and bool(data['channel_telegram']) != messaging.telegram_enabled():
            messaging.set_telegram_enabled(data['channel_telegram'])
        if 'channel_zalo' in data and messaging.zalo_enabled() is not None:
            messaging.set_zalo_enabled(data['channel_zalo'])
    token = data.get('bot_token', None)
    row.token_changed = False
    row.token_cleared = False
    if data.get('clear_token') is True and bot_token(row):
        # Xóa token (nút «Xóa token» ở mục Telegram): tắt webhook bot cũ, quên tên / offset / trạng thái kiểm tra.
        # Không đụng is_active — công tắc chung cho cả Zalo; không có token thì kênh Telegram tự không gửi.
        _retire_bot(bot_token(row))
        row.bot_token = ''
        row.bot_ok = False
        row.bot_username = ''
        row.bot_checked_at = None
        row.update_offset = 0
        row.token_changed = True
        row.token_cleared = True
    elif token is not None and str(token).strip():
        new_token = str(token).strip()[:128]
        if not PLAIN_TOKEN.match(new_token):
            raise ValueError('Token bot không đúng định dạng (dạng 123456:ABC…, lấy từ BotFather)')
        old_token = bot_token(row)
        if new_token != old_token:
            _retire_bot(old_token)
            row.bot_token = encrypt_secret(new_token)
            # Bot mới: tên, offset getUpdates và trạng thái kiểm tra của bot cũ không còn đúng.
            row.bot_ok = False
            row.bot_username = ''
            row.bot_checked_at = None
            row.update_offset = 0
            row.token_changed = True
    row.save()
    row = refresh_next_run(row)
    if row.send_time != previous_time or (row.send_target or '') != (previous_target or ''):
        TelegramDigestStamp.objects.filter(work_date=_upcoming_work_date(row)).delete()
    return row


def clean_base_url(raw):
    """Địa chỉ gốc của ứng dụng gắn vào tin: chỉ http(s)://tên-miền[:cổng], không đường dẫn con."""
    from urllib.parse import urlsplit

    text = str(raw or '').strip()
    if not text:
        return ''
    parts = urlsplit(text)
    if (
        parts.scheme not in ('http', 'https')
        or not parts.hostname
        or parts.username or parts.password
        or parts.query or parts.fragment
        or parts.path not in ('', '/')
    ):
        raise ValueError('Địa chỉ ứng dụng phải dạng https://ten-mien (không kèm đường dẫn, tham số)')
    return f'{parts.scheme}://{parts.netloc}'[:255]


def _retire_bot(old_token):
    """Đổi token: tắt webhook của bot cũ để nó không còn nhận lượt bấm. Lỗi không chặn việc lưu."""
    if not old_token:
        return
    try:
        telegram_api(old_token, 'deleteWebhook', {'drop_pending_updates': False}, timeout=10)
    except Exception:
        logger.warning('telegram retire old bot failed', exc_info=True)


def check_bot(row):
    token = bot_token(row)
    if not token:
        raise RuntimeError('Chưa có token bot')
    body = telegram_api(token, 'getMe')
    result = body.get('result') or {}
    username = (result.get('username') or '').strip()
    if username:
        row.bot_username = username[:64]
    row.bot_ok = True
    row.bot_checked_at = timezone.now()
    row.save(update_fields=['bot_username', 'bot_ok', 'bot_checked_at', 'updated_at'])
    return result


def _code_beside(site, code):
    """Mã hiện dưới tiêu đề; bỏ khi trùng tên công trình hoặc khi tiêu đề đã là mã."""
    site = (site or '').strip()
    code = (code or '').strip()
    if not site or site.casefold() == code.casefold():
        return ''
    return code


def _repair_code(repair):
    """Mã phiếu Sửa chữa (services/repair_code.py) — dòng mã dưới tiêu đề thẻ."""
    try:
        from app.services.repair_code import code_for

        return code_for(repair)
    except Exception:
        return ''


def _clip(value, limit=220):
    text = ' '.join(str(value or '').split())
    if len(text) <= limit:
        return text
    return text[: limit - 1].rstrip() + '…'


def _enabled(row, kind):
    return {
        'maintenance': row.notify_maintenance,
        'incident': row.notify_incident,
        'repair': row.notify_repair,
        'construction': row.notify_construction,
        'project': row.notify_project,
    }.get(kind, False)


def _abs(row, path):
    base = app_base_url(row)
    if not path:
        return base
    if path.startswith('http://') or path.startswith('https://'):
        return path
    if not base:
        return path
    return f'{base}{path}'


def _executor_path(kind, source_id, day):
    query = urlencode({
        'source_type': kind,
        'source_id': source_id,
        'day': day.isoformat(),
    })
    return f'/tasks?{query}'


def _lead_path(kind, source_id, project_id=None):
    if kind == 'maintenance':
        return f'/assignments?id={source_id}'
    if kind == 'incident':
        return f'/incidents?id={source_id}'
    if kind == 'repair':
        return f'/repairs?id={source_id}'
    if kind == 'construction':
        return f'/assignments/construction?id={source_id}'
    if kind == 'project':
        return f'/projects/{project_id}?tab=staffing&task={source_id}'
    return '/tasks'


def _format_date_ranges(shift_map, *, with_shift=True):
    """Ngày liền nhau cùng ca gộp thành «dd/mm → dd/mm/yyyy»."""
    parsed = []
    for iso in sorted(shift_map or {}):
        try:
            parsed.append((date.fromisoformat(iso), shift_map[iso] or 'full'))
        except ValueError:
            parsed.append((None, shift_map[iso] or 'full', iso))
    ranges = []
    for item in parsed:
        if item[0] is None:
            ranges.append([None, None, item[1], item[2]])
            continue
        day, shift = item
        if (
            ranges
            and ranges[-1][1] is not None
            and ranges[-1][2] == shift
            and (day - ranges[-1][1]).days == 1
        ):
            ranges[-1][1] = day
        else:
            ranges.append([day, day, shift, None])
    parts = []
    for start, end, shift, raw in ranges:
        if raw:
            label = raw
        elif start == end:
            label = start.strftime('%d/%m/%Y')
        else:
            head = start.strftime('%d/%m') if start.year == end.year else start.strftime('%d/%m/%Y')
            label = f'{head} → {end.strftime("%d/%m/%Y")}'
        if with_shift:
            label = f'{label} ({SHIFT_LABEL.get(shift, "Cả ngày")})'
        parts.append(label)
    return ', '.join(parts)


def _shift_code(value):
    return value or 'full'


def _dates_only_added(old_map, new_map):
    """Thêm ngày mới, các ngày cũ giữ nguyên ca. Không coi đó là đổi lịch."""
    if not new_map:
        return False
    if not old_map:
        return True
    if not set(old_map).issubset(new_map):
        return False
    return all(_shift_code(old_map[day]) == _shift_code(new_map[day]) for day in old_map)


def _assigned_span(old_map, new_map):
    """Dự án và hạng mục nhỏ: chỉ ngày vừa giao. Ngày liền nhau gộp đến ngày cuối của lần giao."""
    new_map = new_map or {}
    old_map = old_map or {}
    if not new_map:
        return {}
    added = {iso: new_map[iso] for iso in new_map if iso not in old_map}
    if added:
        return added
    changed = {
        iso: new_map[iso]
        for iso in new_map
        if _shift_code(new_map.get(iso)) != _shift_code(old_map.get(iso))
    }
    return changed or dict(new_map)


def _h(value):
    return html.escape(str(value or ''), quote=False)


def _open_link(url):
    url = (url or '').strip()
    if not url:
        return ''
    if url.startswith('http://') or url.startswith('https://'):
        href = html.escape(url, quote=True)
        return f'🔗 <a href="{href}">Mở việc</a>'
    return f'🔗 Mở việc: {_h(url)}'


def _html_message_to_plain(text):
    """Khi Telegram từ chối HTML, hiện lại nguyên đường dẫn."""
    plain = re.sub(
        r'<a href="([^"]*)">.*?</a>',
        lambda match: html.unescape(match.group(1)),
        text,
        flags=re.DOTALL,
    )
    plain = re.sub(r'<[^>]+>', '', plain)
    return html.unescape(plain)


def _day_label(day):
    return f'{WEEKDAY_LABEL[day.weekday()]} {day.strftime("%d/%m/%Y")}'


def _job_title(kind, site):
    icon = KIND_ICON.get(kind, '📌')
    label = KIND_LABEL.get(kind, 'Công việc')
    return f'{icon} {label} · {site or "Chưa có công trình"}'


def _names_text(names):
    names = [name for name in names if name]
    shown = names[:TEAM_SHOWN]
    text = ', '.join(_h(name) for name in shown)
    rest = len(names) - len(shown)
    return f'{text} +{rest} người' if rest > 0 else text


def _person_name(user):
    if user is None:
        return ''
    return ' '.join((user.full_name or user.username or '').split())


def _team_names(people, user_ids, exclude):
    """Họ tên (A→Z) của những người trong user_ids, bỏ chính người nhận."""
    names = {_person_name(people.get(uid)) for uid in user_ids if uid not in exclude}
    return sorted((name for name in names if name), key=_name_key)


def _job_lines(*, kind, site, code='', system='', batch='', description='', shift='', role='', url='',
               dates='', event='', lead_name='', team=None):
    """Thẻ một việc: dòng sự kiện (nếu có) · tiêu đề đậm · mã / hệ thống · mô tả · khi nào · vai trò · người."""
    lines = []
    if event:
        lines.append(f'<b>{_h(event)}</b>')
    lines.append(f'<b>{_h(_job_title(kind, site))}</b>')
    meta = [code, system, f'Đợt {batch}' if kind == 'maintenance' and batch else '']
    meta_line = ' · '.join(_h(bit.strip()) for bit in meta if bit and bit.strip())
    if meta_line:
        lines.append(meta_line)
    description = (description or '').strip()
    if description and description != (code or '').strip():
        if len(description) > DESCRIPTION_INLINE:
            lines.append(f'<blockquote expandable>{_h(description)}</blockquote>')
        else:
            lines.append(_h(description))
    details = []
    when = ' · '.join(bit for bit in (dates, SHIFT_PHRASE.get(shift, shift) if shift else '') if bit)
    if when:
        details.append(f'🗓️ {_h(when)}')
    if role in ROLE_LINE:
        details.append(ROLE_LINE[role])
    if role == 'executor' and lead_name:
        details.append(f'👤 Phụ trách: {_h(lead_name)}')
    if team is not None:
        if role == 'lead':
            details.append(f'👥 Thực hiện: {_names_text(team)}' if team else '⚠️ Chưa có người thực hiện')
        elif role in ('both', 'executor') and team:
            details.append(f'👥 Cùng làm: {_names_text(team)}')
    link = _open_link(url)
    if link:
        details.append(link)
    if details:
        lines.append('')
        lines.extend(details)
    return lines


# ---------------------------------------------------------------- thẻ gom nhiều hệ thống (2026-12-18)
# Bảo trì cùng công trình + cùng ngày (+ cùng người nhận) = MỘT thẻ, mỗi hệ thống một dòng (người dùng chốt
# 2026-12-18). Tin theo giờ gom trong `_send_digest_messages`; tin gửi ngay gom qua hàng chờ ngắn
# `GROUP_HOLD_SECONDS` (form Điều phối lưu mỗi hệ thống một request) — `_group_push` / `flush_groups`.

GROUP_KINDS = ('maintenance',)


def _merge_role(roles):
    roles = {role for role in roles if role}
    if 'both' in roles or ('lead' in roles and 'executor' in roles):
        return 'both'
    return next(iter(roles), '')


def _group_lines(*, kind, site, entries, role='', url='', dates='', event='', lead_name='', team=None,
                 tail=None):
    """Thẻ gom: tiêu đề · «N hệ thống:» mỗi hệ thống một dòng (hệ thống · đợt · khi nào) · khi nào · vai trò · người."""
    lines = []
    if event:
        lines.append(f'<b>{_h(event)}</b>')
    lines.append(f'<b>{_h(_job_title(kind, site))}</b>')
    lines.append(f'{len(entries)} hệ thống:')
    for index, entry in enumerate(entries, 1):
        bits = [entry.get('system') or 'Hệ thống', f'Đợt {entry["batch"]}' if entry.get('batch') else '',
                entry.get('when') or '']
        lines.append(f' {index}. ' + ' · '.join(_h(bit) for bit in bits if bit))
    details = []
    if dates:
        details.append(f'🗓️ {_h(dates)}')
    if role in ROLE_LINE:
        details.append(ROLE_LINE[role])
    if role == 'executor' and lead_name:
        details.append(f'👤 Phụ trách: {_h(lead_name)}')
    if team is not None:
        if role == 'lead':
            details.append(f'👥 Thực hiện: {_names_text(team)}' if team else '⚠️ Chưa có người thực hiện')
        elif role in ('both', 'executor') and team:
            details.append(f'👥 Cùng làm: {_names_text(team)}')
    link = _open_link(url)
    if link:
        details.append(link)
    if details:
        lines.append('')
        lines.extend(details)
    lines.extend(tail or [])
    return lines


def group_digest_items(items):
    """Việc bảo trì cùng công trình của một người trong ngày → một mục {'group': [...]}; việc khác giữ nguyên."""
    out, groups = [], {}
    for item in items:
        if item.get('kind') not in GROUP_KINDS or not (item.get('site') or '').strip():
            out.append(item)
            continue
        key = (item['kind'], _name_key(item['site']))
        if key in groups:
            groups[key]['group'].append(item)
            continue
        holder = {'group': [item], 'kind': item['kind'], 'source_id': item['source_id'], 'site': item['site']}
        groups[key] = holder
        out.append(holder)
    return [entry['group'][0] if 'group' in entry and len(entry['group']) == 1 else entry for entry in out]


def _when_of(shifts):
    shifts = {s for s in shifts if s is not None}
    if len(shifts) == 1:
        return SHIFT_PHRASE.get(next(iter(shifts)) or '') or ''
    return ''


def format_group_card(day, holder):
    members = holder['group']
    role = _merge_role(item.get('role') for item in members)
    teams = set()
    for item in members:
        teams.update(item.get('team') or [])
    lead_names = [item.get('lead_name') for item in members if item.get('lead_name')]
    shifts = {item.get('shift') or '' for item in members}
    same_shift = _when_of(shifts) if len(shifts) == 1 else ''
    entries = [{
        'system': item.get('system') or '',
        'batch': item.get('batch') or '',
        'when': '' if same_shift else (SHIFT_PHRASE.get(item.get('shift') or '') or 'Phụ trách'),
    } for item in members]
    dates = ' · '.join(bit for bit in (_day_label(day), same_shift) if bit)
    lead_first = next((item for item in members if item.get('role') in ('lead', 'both')), members[0])
    return '\n'.join(_group_lines(
        kind=holder['kind'], site=holder.get('site') or '', entries=entries, role=role,
        url=lead_first.get('url') or '', dates=dates, lead_name=lead_names[0] if lead_names else '',
        team=sorted(teams, key=_name_key) if any(item.get('team') is not None for item in members) else None,
    ))


def _item_key(item):
    return (
        item['kind'],
        item['source_id'],
        item['role'],
        item.get('shift') or '',
        item.get('description') or '',
        item.get('system') or '',
        item.get('batch') or '',
    )


def _fingerprint(items):
    payload = json.dumps([_item_key(item) for item in items], ensure_ascii=False)
    return hashlib.sha256(payload.encode('utf-8')).hexdigest()


def _log(user, *, kind, status, detail, source_type='', source_id=None, work_date=None):
    TelegramMessageLog.objects.create(
        user=user if getattr(user, 'pk', None) else None,
        recipient_name=(getattr(user, 'full_name', None) or '')[:255],
        source_type=source_type or '',
        source_id=source_id,
        work_date=work_date,
        kind=kind,
        status=status,
        detail=_clip(detail, 500),
    )


def _prune_logs():
    total = TelegramMessageLog.objects.count()
    if total <= LOG_KEEP:
        return
    keep_ids = list(
        TelegramMessageLog.objects.order_by('-id').values_list('id', flat=True)[:LOG_KEEP]
    )
    if keep_ids:
        TelegramMessageLog.objects.exclude(id__in=keep_ids).delete()


def send_text(row, chat_id, text, *, parse_mode=None, reply_markup=None):
    token = bot_token(row)
    if not token or not chat_id:
        raise RuntimeError('Chưa liên kết Telegram')
    body = text if len(text) <= 4000 else text[:3990].rstrip() + '…'
    payload = {
        'chat_id': chat_id,
        'text': body,
        'disable_web_page_preview': True,
    }
    if parse_mode:
        payload['parse_mode'] = parse_mode
    if reply_markup:
        payload['reply_markup'] = reply_markup
    try:
        return telegram_api(token, 'sendMessage', payload)
    except RuntimeError:
        if parse_mode != 'HTML':
            raise
        plain = _html_message_to_plain(body)
        fallback = {
            'chat_id': chat_id,
            'text': plain if len(plain) <= 4000 else plain[:3990].rstrip() + '…',
            'disable_web_page_preview': True,
        }
        if reply_markup:
            fallback['reply_markup'] = reply_markup
        return telegram_api(token, 'sendMessage', fallback)


def _task_keyboard(user, items, *, numbered=True):
    """Nút Đang làm / Hoàn thành cho việc người nhận phụ trách. Lỗi không chặn việc gửi tin."""
    try:
        from app.services.telegram_actions import keyboard_for_items
        return keyboard_for_items(user, items, numbered=numbered)
    except Exception:
        logger.warning('telegram task keyboard failed user=%s', getattr(user, 'id', None), exc_info=True)
        return None


def _log_headline(text):
    """Hai dòng đầu (dòng sự kiện + tiêu đề việc) cho Nhật ký."""
    lines = [line.strip() for line in _html_message_to_plain(text).split('\n') if line.strip()]
    return ' — '.join(lines[:2])


def _deliver(row, user, text, *, kind, source_type='', source_id=None, work_date=None, reply_markup=None,
             track=False):
    """Gửi một tin cho user. track=True = thẻ việc: ghi message_id để dọn khi việc xong (telegram_cleanup)."""
    if user is None:
        return False
    if getattr(user, 'is_terminated', False) or (user.status or '') != 'active':
        _log(user, kind=kind, status=TelegramMessageLog.STATUS_SKIPPED, detail='Tài khoản không còn hoạt động',
             source_type=source_type, source_id=source_id, work_date=work_date)
        return False
    from app.services import messaging

    channel = messaging.channel_of(user)
    if channel == messaging.CHANNEL_ZALO:
        ok, error = messaging.deliver_zalo(user, text, reply_markup, kind=kind)
        _log(user, kind=kind, status=TelegramMessageLog.STATUS_SENT if ok else TelegramMessageLog.STATUS_FAILED,
             detail=f'[Zalo] {_log_headline(text) if ok else error}',
             source_type=source_type, source_id=source_id, work_date=work_date)
        return ok
    if channel is None:
        detail = ('Kênh nhận tin của người này đang tắt (tab Gửi việc → Kênh gửi)'
                  if messaging.is_linked(user) else 'Chưa liên kết Telegram / Zalo')
        _log(user, kind=kind, status=TelegramMessageLog.STATUS_SKIPPED, detail=detail,
             source_type=source_type, source_id=source_id, work_date=work_date)
        return False
    if not bot_token(row):
        _log(user, kind=kind, status=TelegramMessageLog.STATUS_SKIPPED, detail='Bot Telegram chưa có token',
             source_type=source_type, source_id=source_id, work_date=work_date)
        return False
    try:
        body = send_text(row, user.telegram_chat_id, text, parse_mode='HTML', reply_markup=reply_markup)
    except Exception as exc:
        logger.warning('telegram send failed user=%s: %s', user.id, exc)
        _log(user, kind=kind, status=TelegramMessageLog.STATUS_FAILED, detail=str(exc),
             source_type=source_type, source_id=source_id, work_date=work_date)
        return False
    _log(user, kind=kind, status=TelegramMessageLog.STATUS_SENT, detail=_log_headline(text),
         source_type=source_type, source_id=source_id, work_date=work_date)
    if track:
        try:
            from app.services.telegram_cleanup import register_card
            register_card(user.telegram_chat_id, body, kind=source_type, source_id=source_id, user=user,
                          with_buttons=bool(reply_markup))
        except Exception:
            logger.warning('telegram cleanup register failed', exc_info=True)
    return True


def _channel_payload():
    from app.services import messaging

    try:
        zalo_on = messaging.zalo_enabled()
    except Exception:
        zalo_on = None
    try:
        from app.services import zalo_service
        zalo_token = bool(zalo_service.bot_token(zalo_service.get_settings()))
    except Exception:
        zalo_token = False
    return {
        'channel_telegram': messaging.telegram_enabled(),
        'channel_zalo': bool(zalo_on),
        'channel_zalo_available': zalo_on is not None,
        'zalo_token_set': zalo_token,
    }


def _zalo_ready():
    try:
        from app.services.messaging import zalo_ready
        return bool(zalo_ready())
    except Exception:
        return False


def _any_channel(row):
    """Có bot gửi được: Telegram có token hoặc Zalo có token (services/messaging.py)."""
    try:
        from app.services.messaging import any_channel
        return any_channel(row)
    except Exception:
        return bool(bot_token(row))


def _group_rows(rows, key_fn):
    grouped = {}
    for row in rows:
        key = key_fn(row)
        if key is None:
            continue
        bucket = grouped.setdefault(key, {'shifts': {}, 'row': row})
        bucket['shifts'][int(row.user_id)] = row.shift or 'full'
    return grouped


def collect_slots(day, row):
    """Các phiếu có người trên lưới đúng một ngày."""
    slots = []
    if row.notify_maintenance:
        staffing = PersonnelTaskDailyStaffing.objects.filter(
            work_date=day,
            personnel_task__work_type='maintenance',
            personnel_task__from_execution_plan=False,
        ).exclude(
            personnel_task__status__in=CLOSED_MAINTENANCE,
        ).select_related('personnel_task', 'personnel_task__building', 'personnel_task__system_type', 'personnel_task__leader')
        for bucket in _group_rows(staffing, lambda item: item.personnel_task_id).values():
            task = bucket['row'].personnel_task
            building = getattr(task, 'building', None)
            system = getattr(task, 'system_type', None)
            slots.append({
                'kind': 'maintenance',
                'source_id': task.id,
                'project_id': None,
                'executor_source_id': task.id,
                'site': getattr(building, 'name', '') or '',
                'system': (getattr(system, 'name', None) or '').strip(),
                'batch': str(task.so_thu_tu_dot) if task.so_thu_tu_dot else '',
                'description': _clip(task.description),
                'leader_id': task.leader_id,
                'shifts': bucket['shifts'],
            })
    if row.notify_incident:
        staffing = PersonnelTaskDailyStaffing.objects.filter(
            work_date=day,
            personnel_task__work_type='incident',
            personnel_task__incident__isnull=False,
        ).exclude(
            personnel_task__incident__status__in=CLOSED_INCIDENT,
        ).select_related(
            'personnel_task__incident',
            'personnel_task__incident__building',
            'personnel_task__incident__leader',
            'personnel_task__incident__system_type',
        )
        for bucket in _group_rows(staffing, lambda item: item.personnel_task.incident_id).values():
            incident = bucket['row'].personnel_task.incident
            building = getattr(incident, 'building', None)
            system = getattr(incident, 'system_type', None)
            slots.append({
                'kind': 'incident',
                'source_id': incident.id,
                'project_id': None,
                'executor_source_id': incident.id,
                'site': getattr(building, 'name', '') or '',
                'system': (getattr(system, 'name', None) or '').strip(),
                'batch': '',
                'description': _clip(incident.description or incident.error_description or incident.title),
                'leader_id': incident.leader_id,
                'shifts': bucket['shifts'],
            })
    if row.notify_repair:
        staffing = RepairDailyStaffing.objects.filter(work_date=day).exclude(
            repair__status__in=CLOSED_REPAIR,
        ).select_related('repair', 'repair__leader', 'repair__equipment', 'repair__equipment__system_type')
        for bucket in _group_rows(staffing, lambda item: item.repair_id).values():
            repair = bucket['row'].repair
            equipment = getattr(repair, 'equipment', None)
            equipment_system = getattr(equipment, 'system_type', None) if equipment is not None else None
            slots.append({
                'kind': 'repair',
                'source_id': repair.id,
                'project_id': None,
                'executor_source_id': repair.id,
                'code': _repair_code(repair),
                'site': repair.building_name or '',
                'system': (repair.system_type_name or '').strip() or (getattr(equipment_system, 'name', None) or '').strip(),
                'batch': '',
                'description': _clip(repair.description or repair.equipment_name),
                'leader_id': repair.leader_id,
                'shifts': bucket['shifts'],
            })
    if row.notify_construction:
        staffing = ConstructionWorkDailyStaffing.objects.filter(work_date=day).exclude(
            construction_work__status__in=CLOSED_CONSTRUCTION,
        ).select_related('construction_work', 'construction_work__leader')
        for bucket in _group_rows(staffing, lambda item: item.construction_work_id).values():
            work = bucket['row'].construction_work
            slots.append({
                'kind': 'construction',
                'source_id': work.id,
                'project_id': None,
                'executor_source_id': work.id,
                'site': (work.building_name or '').strip() or (work.name or '').strip(),
                'code': _code_beside(work.building_name, work.name),
                'system': (work.system or '').strip(),
                'batch': '',
                'description': _clip(work.description),
                'leader_id': work.leader_id,
                'shifts': bucket['shifts'],
            })
    if row.notify_project:
        staffing = ProjectTaskDailyStaffing.objects.filter(work_date=day).exclude(
            task__status='completed',
        ).exclude(
            task__project__status__in=CLOSED_PROJECT,
        ).select_related('task', 'task__project', 'task__project__building', 'task__project__project_manager')
        for bucket in _group_rows(staffing, lambda item: item.task_id).values():
            task = bucket['row'].task
            project = task.project
            building = getattr(project, 'building', None)
            site_name = getattr(building, 'name', '') or (project.building_name or '') or (project.name or '')
            site_code = (getattr(building, 'code', None) or '').strip() or (project.code or '').strip()
            desc_bits = [task.name or '']
            if task.description:
                desc_bits.append(task.description)
            slots.append({
                'kind': 'project',
                'source_id': task.id,
                'project_id': project.id,
                'executor_source_id': project.id,
                'site': site_name or site_code,
                'code': _code_beside(site_name, site_code),
                'system': '',
                'batch': '',
                'description': _clip(' · '.join(bit for bit in desc_bits if bit)),
                'leader_id': project.project_manager_id,
                'shifts': bucket['shifts'],
            })
    return slots


def _name_key(name):
    return ' '.join((name or '').split()).casefold()


def _resolve_lead_recipient(leader):
    """Người nhận tin phụ trách: chính người đó, hoặc tài khoản / hồ sơ nhân viên đã liên kết (Telegram hoặc Zalo)."""
    from app.services.messaging import reachable, reachable_q

    if leader is None:
        return None
    if reachable(leader):
        return leader.id
    if getattr(leader, 'staff_profile_id', None):
        linked = User.objects.filter(pk=leader.staff_profile_id)
    else:
        linked = User.objects.filter(staff_profile_id=leader.id)
    return linked.filter(reachable_q()).values_list('id', flat=True).first()


def _bind_lead_recipients(slots):
    pending = [slot for slot in slots if 'lead_recipient_id' not in slot]
    if not pending:
        return slots
    ids = set()
    for slot in pending:
        ids.update(slot.get('shifts') or {})
        if slot.get('leader_id'):
            ids.add(slot['leader_id'])
    users = {user.id: user for user in User.objects.filter(pk__in=ids)} if ids else {}
    for slot in pending:
        slot['lead_recipient_id'] = _resolve_lead_recipient(users.get(slot.get('leader_id')))
        slot['people'] = {uid: users[uid] for uid in (slot.get('shifts') or {}) if uid in users}
        slot['leader_name'] = _person_name(users.get(slot.get('leader_id')))
    return slots


def _self_ids(user_id, *, leader_id, lead_recipient_id):
    """Người nhận và hồ sơ / tài khoản cùng người (khi họ nhận tin phụ trách thay cho hồ sơ)."""
    ids = {user_id}
    if leader_id and user_id in (leader_id, lead_recipient_id):
        ids.update(uid for uid in (leader_id, lead_recipient_id) if uid)
    return ids


def _people_fields(*, me, leader_id, leader_name, people, worker_ids):
    """lead_name + team cho thẻ việc: người phụ trách thấy ai thực hiện, người thực hiện thấy ai phụ trách / cùng làm."""
    return {
        'lead_name': '' if leader_id in me else leader_name,
        'team': _team_names(people, worker_ids, me),
    }


def _role_for(user_id, *, leader_id, lead_recipient_id, is_executor, notify_lead):
    is_lead = notify_lead and lead_recipient_id == user_id
    aliased = bool(lead_recipient_id and lead_recipient_id != leader_id)
    if is_lead and is_executor and not aliased:
        return 'both'
    if is_lead:
        return 'lead'
    if is_executor:
        return 'executor'
    return ''


def items_for_user(slots, user_id, row, day):
    _bind_lead_recipients(slots)
    items = []
    for slot in slots:
        shift = slot['shifts'].get(user_id)
        is_executor = row.notify_executor and shift is not None
        role = _role_for(
            user_id,
            leader_id=slot.get('leader_id'),
            lead_recipient_id=slot.get('lead_recipient_id'),
            is_executor=is_executor,
            notify_lead=row.notify_lead,
        )
        if not role:
            continue
        path = _lead_path(slot['kind'], slot['source_id'], slot['project_id']) if role == 'lead' else _executor_path(
            slot['kind'], slot['executor_source_id'], day,
        )
        me = _self_ids(user_id, leader_id=slot.get('leader_id'), lead_recipient_id=slot.get('lead_recipient_id'))
        items.append({
            'kind': slot['kind'],
            'source_id': slot['source_id'],
            'site': slot['site'],
            'code': slot.get('code') or '',
            'system': slot.get('system') or '',
            'batch': slot.get('batch') or '',
            'description': slot['description'],
            'role': role,
            'shift': shift or '',
            'url': _abs(row, path),
            **_people_fields(
                me=me, leader_id=slot.get('leader_id'), leader_name=slot.get('leader_name') or '',
                people=slot.get('people') or {}, worker_ids=slot['shifts'],
            ),
        })
    items.sort(key=_item_key)
    return items


def _display_key(item):
    return (SHIFT_ORDER.get(item.get('shift') or '', 3), _name_key(item.get('site')), item['kind'], item['source_id'])


def _digest_heading(day):
    today = timezone.localdate()
    if day == today:
        head = 'Việc hôm nay'
    elif day == today + timedelta(days=1):
        head = 'Việc ngày mai'
    else:
        head = 'Việc ngày'
    return f'📋 <b>{head} · {_day_label(day)}</b>'


def format_digest(day, items, *, already_sent=None, with_cards=True):
    """Tin tóm tắt đầu ngày: mỗi việc một dòng; chi tiết + nút ở thẻ riêng của từng việc."""
    already_sent = already_sent or {}
    lines = [_digest_heading(day), f'Bạn có {len(items)} việc:']
    for index, item in enumerate(items, 1):
        members = item.get('group') or [item]
        when = _when_of({m.get('shift') or '' for m in members}) or (
            'Nhiều ca' if any(m.get('shift') for m in members) else 'Phụ trách')
        title = _h(_job_title(item['kind'], item.get('site') or ''))
        if len(members) > 1:
            title += f' ({len(members)} hệ thống)'
        line = f'{index}. {title} — {when}'
        sent = [already_sent.get((m['kind'], m['source_id'])) for m in members]
        sent_at = max(sent) if sent and all(sent) else None
        if sent_at:
            line += f' · đã báo {timezone.localtime(sent_at).strftime("%H:%M")}'
        lines.append(line)
    lines.append('')
    lines.append('Chi tiết và nút cập nhật ở các tin bên dưới.' if with_cards else 'Chi tiết đã gửi trong các tin trước.')
    return '\n'.join(lines)


def format_card(day, item):
    """Thẻ một việc của tin theo giờ (nút cập nhật gắn ngay dưới)."""
    return '\n'.join(_job_lines(
        kind=item['kind'],
        site=item.get('site') or '',
        code=item.get('code') or '',
        system=item.get('system') or '',
        batch=item.get('batch') or '',
        description=item.get('description') or '',
        shift=item.get('shift') or '',
        role=item.get('role') or '',
        url=item.get('url') or '',
        dates=_day_label(day),
        lead_name=item.get('lead_name') or '',
        team=item.get('team'),
    ))


def _notified_today(user_ids, day):
    """(người, loại, id phiếu) → giờ đã gửi tin tức thì / đổi lịch hôm nay (để tin theo giờ không gửi lại thẻ)."""
    if not user_ids:
        return {}
    start = timezone.make_aware(datetime.combine(timezone.localdate(), datetime.min.time()))
    rows = TelegramMessageLog.objects.filter(
        user_id__in=user_ids,
        kind__in=[TelegramMessageLog.KIND_IMMEDIATE, TelegramMessageLog.KIND_CHANGE],
        status=TelegramMessageLog.STATUS_SENT,
        created_at__gte=start,
        source_id__isnull=False,
        work_date__lte=day,
    ).values_list('user_id', 'source_type', 'source_id', 'created_at')
    found = {}
    for uid, source_type, source_id, created_at in rows:
        key = (uid, source_type, source_id)
        if key not in found or created_at > found[key]:
            found[key] = created_at
    return found


def assignments_by_user(day, row):
    slots = _bind_lead_recipients(collect_slots(day, row))
    user_ids = set()
    for slot in slots:
        if row.notify_executor:
            user_ids.update(slot['shifts'])
        if row.notify_lead and slot.get('lead_recipient_id'):
            user_ids.add(slot['lead_recipient_id'])
    grouped = {}
    for uid in user_ids:
        items = items_for_user(slots, uid, row, day)
        if items:
            grouped[uid] = items
    return grouped


def _remember(user_id, day, items):
    fingerprint = _fingerprint(items)
    TelegramDigestStamp.objects.update_or_create(
        user_id=user_id,
        work_date=day,
        defaults={'fingerprint': fingerprint},
    )


def _send_digest_messages(row, user, day, items, notified):
    """Tin tóm tắt (khi ≥ 2 việc hoặc có việc đã báo trong ngày) rồi mỗi việc một thẻ kèm nút.

    Việc đã có tin tức thì / đổi lịch hôm nay chỉ nằm trong tin tóm tắt, không gửi lại thẻ.
    Dừng ở tin lỗi đầu tiên (chưa liên kết, mất mạng) để không ghi nhật ký lặp."""
    ordered = sorted(items, key=_display_key)
    uid = getattr(user, 'id', None)
    already = {
        (item['kind'], item['source_id']): notified[(uid, item['kind'], item['source_id'])]
        for item in ordered
        if (uid, item['kind'], item['source_id']) in notified
    }
    cards = group_digest_items([item for item in ordered if (item['kind'], item['source_id']) not in already])
    summary = group_digest_items(ordered)
    messages = []
    if len(summary) > 1 or already:
        first = ordered[0]
        # Tin tóm tắt gồm nhiều việc: không dọn theo một việc.
        messages.append((
            format_digest(day, summary, already_sent=already, with_cards=bool(cards)),
            None, first['kind'], first['source_id'], False,
        ))
    for item in cards:
        if 'group' in item:
            # Thẻ gom nhiều hệ thống: không tự dọn theo một hệ thống (hệ thống khác có thể chưa xong).
            messages.append((
                format_group_card(day, item), _task_keyboard(user, item['group'], numbered=True),
                item['kind'], item['source_id'], False,
            ))
            continue
        messages.append((
            format_card(day, item), _task_keyboard(user, [item], numbered=False), item['kind'], item['source_id'],
            True,
        ))
    delivered = False
    for text, markup, source_type, source_id, track in messages:
        ok = _deliver(
            row, user, text,
            kind=TelegramMessageLog.KIND_SCHEDULED,
            source_type=source_type,
            source_id=source_id,
            work_date=day,
            reply_markup=markup,
            track=track,
        )
        if not ok:
            break
        delivered = True
    return delivered


def send_digest_for_date(day, row=None, *, force=False):
    row = row or get_settings()
    if not row.is_active or not _any_channel(row):
        return {'sent': 0, 'skipped': 0}
    grouped = assignments_by_user(day, row)
    users = {
        user.id: user
        for user in User.objects.filter(pk__in=grouped)
    } if grouped else {}
    stamps = {
        stamp.user_id: stamp.fingerprint
        for stamp in TelegramDigestStamp.objects.filter(work_date=day, user_id__in=grouped)
    } if grouped else {}
    notified = _notified_today(list(grouped), day)
    sent = 0
    skipped = 0
    seen = set(grouped)
    for uid, items in grouped.items():
        fingerprint = _fingerprint(items)
        if not force and stamps.get(uid) == fingerprint:
            skipped += 1
            continue
        if _send_digest_messages(row, users.get(uid), day, items, notified):
            _remember(uid, day, items)
            sent += 1
    # Người không còn việc trong ngày: xóa dấu để lần sau có việc thì gửi lại.
    TelegramDigestStamp.objects.filter(work_date=day).exclude(user_id__in=seen).delete()
    return {'sent': sent, 'skipped': skipped}


def run_due_digest(now=None, force=False):
    row = get_settings()
    now = now or timezone.now()
    if not row.is_active or not _any_channel(row):
        return {'sent': 0, 'reason': 'inactive'}
    if not force and (row.next_run is None or row.next_run > now):
        return {'sent': 0, 'reason': 'waiting'}
    slot = timezone.localtime(row.next_run or now)
    work_day = slot.date()
    if (row.send_target or TelegramSettings.SEND_TODAY) == TelegramSettings.SEND_TOMORROW:
        work_day = work_day + timedelta(days=1)
    if force and row.next_run and row.next_run > now:
        work_day = timezone.localdate(now)
        if row.send_target == TelegramSettings.SEND_TOMORROW:
            work_day = work_day + timedelta(days=1)
    result = send_digest_for_date(work_day, row, force=force)
    row.last_run = now
    row.next_run = compute_next_run(row, now)
    row.save(update_fields=['last_run', 'next_run', 'updated_at'])
    _prune_logs()
    result['work_date'] = work_day.isoformat()
    return result


def _current_snapshot(kind, source_id):
    if kind == 'maintenance':
        qs = PersonnelTaskDailyStaffing.objects.filter(personnel_task_id=source_id)
    elif kind == 'incident':
        qs = PersonnelTaskDailyStaffing.objects.filter(
            personnel_task__incident_id=source_id,
            personnel_task__work_type='incident',
        )
    elif kind == 'repair':
        qs = RepairDailyStaffing.objects.filter(repair_id=source_id)
    elif kind == 'construction':
        qs = ConstructionWorkDailyStaffing.objects.filter(construction_work_id=source_id)
    elif kind == 'project':
        qs = ProjectTaskDailyStaffing.objects.filter(task_id=source_id)
    else:
        return {}
    return snapshot_staffing(qs)


def _meta(kind, source_id):
    if kind == 'maintenance':
        from app.models import PersonnelTask
        task = PersonnelTask.objects.select_related('building', 'system_type', 'leader').filter(pk=source_id).first()
        if task is None or (task.status or '') in CLOSED_MAINTENANCE:
            return None
        building = getattr(task, 'building', None)
        system = getattr(task, 'system_type', None)
        return {
            'kind': kind,
            'source_id': task.id,
            'project_id': None,
            'executor_source_id': task.id,
            'site': getattr(building, 'name', '') or '',
            'system': (getattr(system, 'name', None) or '').strip(),
            'batch': str(task.so_thu_tu_dot) if task.so_thu_tu_dot else '',
            'description': _clip(task.description),
            'leader_id': task.leader_id,
        }
    if kind == 'incident':
        from app.models import Incident
        incident = Incident.objects.select_related('building', 'leader', 'system_type').filter(pk=source_id).first()
        if incident is None or (incident.status or '') in CLOSED_INCIDENT:
            return None
        building = getattr(incident, 'building', None)
        system = getattr(incident, 'system_type', None)
        return {
            'kind': kind,
            'source_id': incident.id,
            'project_id': None,
            'executor_source_id': incident.id,
            'site': getattr(building, 'name', '') or '',
            'system': (getattr(system, 'name', None) or '').strip(),
            'batch': '',
            'description': _clip(incident.description or incident.error_description or incident.title),
            'leader_id': incident.leader_id,
        }
    if kind == 'repair':
        from app.models import Repair
        repair = Repair.objects.select_related('leader', 'equipment', 'equipment__system_type').filter(pk=source_id).first()
        if repair is None or (repair.status or '') in CLOSED_REPAIR:
            return None
        equipment = getattr(repair, 'equipment', None)
        equipment_system = getattr(equipment, 'system_type', None) if equipment is not None else None
        return {
            'kind': kind,
            'source_id': repair.id,
            'project_id': None,
            'executor_source_id': repair.id,
            'code': _repair_code(repair),
            'site': repair.building_name or '',
            'system': (repair.system_type_name or '').strip() or (getattr(equipment_system, 'name', None) or '').strip(),
            'batch': '',
            'description': _clip(repair.description or repair.equipment_name),
            'leader_id': repair.leader_id,
        }
    if kind == 'construction':
        from app.models import ConstructionWork
        work = ConstructionWork.objects.select_related('leader').filter(pk=source_id).first()
        if work is None or (work.status or '') in CLOSED_CONSTRUCTION:
            return None
        return {
            'kind': kind,
            'source_id': work.id,
            'project_id': None,
            'executor_source_id': work.id,
            'site': (work.building_name or '').strip() or (work.name or '').strip(),
            'code': _code_beside(work.building_name, work.name),
            'system': (work.system or '').strip(),
            'batch': '',
            'description': _clip(work.description),
            'leader_id': work.leader_id,
        }
    if kind == 'project':
        from app.models import ProjectTask
        task = ProjectTask.objects.select_related('project', 'project__building', 'project__project_manager').filter(pk=source_id).first()
        if task is None or (task.status or '') == 'completed':
            return None
        project = task.project
        if project is None or (project.status or '') in CLOSED_PROJECT:
            return None
        building = getattr(project, 'building', None)
        desc_bits = [task.name or '']
        if task.description:
            desc_bits.append(task.description)
        site_name = getattr(building, 'name', '') or (project.building_name or '') or (project.name or '')
        site_code = (getattr(building, 'code', None) or '').strip() or (project.code or '').strip()
        return {
            'kind': kind,
            'source_id': task.id,
            'project_id': project.id,
            'executor_source_id': project.id,
            'site': site_name or site_code,
            'code': _code_beside(site_name, site_code),
            'system': '',
            'batch': '',
            'description': _clip(' · '.join(bit for bit in desc_bits if bit)),
            'leader_id': project.project_manager_id,
        }
    return None


EVENT_NEW = '🆕 Việc mới được giao'
EVENT_CHANGED = '🔄 Lịch phân công đã đổi'
EVENT_REMOVED = '❌ Bạn đã được rút khỏi phân công'


def _removed_days(old_map, new_map):
    """Ngày (từ hôm nay) người này có trên lưới trước khi lưu mà nay không còn → {iso: ca cũ}."""
    today = timezone.localdate().isoformat()
    return {iso: shift for iso, shift in (old_map or {}).items() if iso >= today and iso not in (new_map or {})}


def _message_for_person(meta, row, *, role, shift_map, removed=False, changed=False, people=None,
                        removed_days=None, reason='', event=None, extra_lines=None):
    """Thẻ việc của tin tức thì; people = lead_name / team từ _people_fields.
    removed_days + reason: ngày bị rút và nguyên nhân người quản lý ghi khi lưu lưới."""
    people = people or {}
    shift = ''
    dates = ''
    if removed:
        event = EVENT_REMOVED
        role = ''
        if removed_days:
            dates = _format_date_ranges(removed_days)
    else:
        event = event or (EVENT_CHANGED if changed else EVENT_NEW)
        values = {shift_map[key] for key in shift_map} if shift_map else set()
        if len(values) == 1:
            shift = next(iter(values))
            dates = _format_date_ranges(shift_map, with_shift=False)
        else:
            dates = _format_date_ranges(shift_map)
    path = _lead_path(meta['kind'], meta['source_id'], meta.get('project_id')) if role == 'lead' else _executor_path(
        meta['kind'], meta['executor_source_id'], timezone.localdate(),
    )
    if role != 'lead' and shift_map:
        first = sorted(shift_map)[0]
        path = _executor_path(meta['kind'], meta['executor_source_id'], date.fromisoformat(first))
    return '\n'.join(_job_lines(
        kind=meta['kind'],
        site=meta['site'] or '',
        code=meta.get('code') or '',
        system=meta.get('system') or '',
        batch=meta.get('batch') or '',
        description=meta.get('description') or '',
        shift=shift,
        role=role,
        url=_abs(row, path),
        dates=dates,
        event=event,
        lead_name=people.get('lead_name') or '',
        team=None if removed else people.get('team'),
    ) + list(extra_lines or []) + _removal_lines(
        removed_days if not removed else None,
        reason if (removed or removed_days) and not extra_lines else '',
    ))


EVENT_TEAM = '👥 Nhân sự phân công đã đổi'


def _team_change_lines(before, after, users, exclude, reason=''):
    """Tin cho người phụ trách (2026-12-17): ai được thêm / rút / đổi ca trên lưới, chỉ ngày từ hôm nay.

    exclude = chính người phụ trách (tài khoản ↔ hồ sơ) — thay đổi của họ đã có tin riêng.
    Trả [] khi không có thay đổi nào của người khác từ hôm nay."""
    today = timezone.localdate().isoformat()
    added, removed, shifted = [], [], []
    for uid in sorted(set(before) | set(after)):
        if uid in exclude:
            continue
        old_map = {iso: v for iso, v in (before.get(uid) or {}).items() if iso >= today}
        new_map = {iso: v for iso, v in (after.get(uid) or {}).items() if iso >= today}
        if old_map == new_map:
            continue
        name = _person_name(users.get(uid)) or f'#{uid}'
        plus = {iso: new_map[iso] for iso in new_map if iso not in old_map}
        minus = {iso: old_map[iso] for iso in old_map if iso not in new_map}
        moved = {
            iso: new_map[iso] for iso in new_map
            if iso in old_map and _shift_code(old_map[iso]) != _shift_code(new_map[iso])
        }
        if plus:
            added.append((name, plus))
        if minus:
            removed.append((name, minus))
        if moved:
            shifted.append((name, moved))
    if not (added or removed or shifted):
        return []
    lines = ['']
    for icon, label, items in (('➕', 'Thêm', added), ('➖', 'Rút', removed), ('🔁', 'Đổi ca', shifted)):
        for name, days in sorted(items, key=lambda item: _name_key(item[0])):
            lines.append(f'{icon} {label}: <b>{_h(name)}</b> · {_h(_format_date_ranges(days))}')
    if reason and removed:
        lines.append(f'📝 Nguyên nhân: {_h(reason)}')
    return lines


def _removal_lines(removed_days, reason):
    """Dòng thêm cho tin đổi lịch có ngày bị rút + nguyên nhân (tin rút hẳn đã ghi ngày ở dòng 🗓️)."""
    lines = []
    if removed_days:
        lines.append(f'➖ Rút khỏi: {_h(_format_date_ranges(removed_days))}')
    if reason:
        lines.append(f'📝 Nguyên nhân: {_h(reason)}')
    return lines


def _first_day(shift_map):
    """Ngày đầu của tin tức thì (ghi vào nhật ký): tin theo giờ chỉ bỏ thẻ khi tin này đã báo tới ngày đó."""
    for iso in sorted(shift_map or {}):
        try:
            return date.fromisoformat(iso)
        except ValueError:
            continue
    return None


def _sends_immediately(row, kind):
    if kind not in IMMEDIATE_KINDS:
        return False
    switch = IMMEDIATE_SWITCH.get(kind)
    return bool(getattr(row, switch, True)) if switch else True


GROUP_HOLD_SECONDS = 8
GROUP_QUEUE_KEY = 'tg:grp:queue'
GROUP_LOCK_KEY = 'tg:grp:lock'
# Test: giữ tin trong hàng chờ để kiểm tra gom (mặc định test gửi ngay như trước).
GROUP_HOLD_IN_TESTS = False


def _group_lock():
    import time
    for _ in range(60):
        try:
            got = cache.add(GROUP_LOCK_KEY, 1, 5)
        except Exception:
            return False
        if got:
            return True
        if got is None:
            # Cache không ghi được (Redis lỗi, IGNORE_EXCEPTIONS): không gom, gửi ngay như cũ.
            return False
        time.sleep(0.05)
    return False


def _group_unlock():
    try:
        cache.delete(GROUP_LOCK_KEY)
    except Exception:
        pass


def _group_push(envelope):
    """Đưa tin gửi ngay của việc bảo trì vào hàng chờ gom. False = không gom được (gửi ngay như cũ)."""
    import time
    envelope = {**envelope, 'at': time.time()}
    if not _group_lock():
        return False
    try:
        queue = cache.get(GROUP_QUEUE_KEY) or []
        queue.append(envelope)
        cache.set(GROUP_QUEUE_KEY, queue, 3600)
    except Exception:
        logger.warning('telegram group queue write failed', exc_info=True)
        return False
    finally:
        _group_unlock()
    if RUN_INLINE:
        if not GROUP_HOLD_IN_TESTS:
            flush_groups(force=True)
        return True

    def _later():
        from django.db import close_old_connections, connection
        try:
            time.sleep(GROUP_HOLD_SECONDS + 0.5)
            flush_groups()
        except Exception:
            logger.exception('telegram group flush failed')
        finally:
            close_old_connections()
            connection.close()

    threading.Thread(target=_later, daemon=False, name='telegram-group').start()
    return True


def _group_key(envelope):
    category = 'removed' if envelope['kind_log'] == TelegramMessageLog.KIND_REMOVAL else 'work'
    return (envelope['user_id'], envelope['kind'], _name_key(envelope['meta'].get('site') or ''),
            envelope.get('work_date') or '', category)


def flush_groups(force=False):
    """Gửi các nhóm đã chờ đủ GROUP_HOLD_SECONDS (force = gửi hết). Chạy ở luồng sau khi lưu + vòng poll / tick."""
    import time
    if not _group_lock():
        return {'sent': 0}
    ready = {}
    try:
        queue = cache.get(GROUP_QUEUE_KEY) or []
        if not queue:
            return {'sent': 0}
        groups = {}
        for envelope in queue:
            groups.setdefault(_group_key(envelope), []).append(envelope)
        now = time.time()
        keep = []
        for key, items in groups.items():
            if force or min(item['at'] for item in items) <= now - GROUP_HOLD_SECONDS:
                ready[key] = items
            else:
                keep.extend(items)
        cache.set(GROUP_QUEUE_KEY, keep, 3600)
    except Exception:
        logger.warning('telegram group queue read failed', exc_info=True)
        return {'sent': 0}
    finally:
        _group_unlock()
    sent = 0
    for items in ready.values():
        try:
            sent += int(_deliver_group(items))
        except Exception:
            logger.exception('telegram group delivery failed')
    return {'sent': sent}


def _envelope_text(envelope, row):
    return _message_for_person(envelope['meta'], row, **envelope['msg'])


def _deliver_group(items):
    row = get_settings()
    user = User.objects.filter(pk=items[0]['user_id']).first()
    if user is None:
        return False
    # Cùng phiếu lưu nhiều lần trong lúc chờ: giữ tin mới nhất của phiếu đó.
    latest = {}
    for envelope in items:
        latest[envelope['source_id']] = envelope
    items = sorted(latest.values(), key=lambda e: (e['meta'].get('system') or '', e['meta'].get('batch') or ''))
    first = items[0]
    if len(items) == 1:
        markup = None
        if first['msg'].get('role') in ('lead', 'both'):
            markup = _task_keyboard(user, [{'kind': first['kind'], 'source_id': first['source_id'],
                                            'role': first['msg']['role']}], numbered=False)
        return _deliver(
            row, user, _envelope_text(first, row), kind=first['kind_log'], source_type=first['kind'],
            source_id=first['source_id'], work_date=_iso_date(first.get('work_date')), reply_markup=markup,
            track=first.get('track', True),
        )
    text = _group_message(items, row)
    keyboard_items = [{'kind': e['kind'], 'source_id': e['source_id'], 'role': e['msg'].get('role') or ''}
                      for e in items]
    markup = None
    if first['kind_log'] != TelegramMessageLog.KIND_REMOVAL:
        markup = _task_keyboard(user, keyboard_items, numbered=True)
    ok = _deliver(
        row, user, text, kind=first['kind_log'], source_type=first['kind'], source_id=first['source_id'],
        work_date=_iso_date(first.get('work_date')), reply_markup=markup,
        # Thẻ gom: không tự dọn theo một hệ thống (hệ thống khác có thể chưa xong).
        track=False,
    )
    if ok:
        # Mỗi phiếu một dòng nhật ký: tin theo giờ biết các việc này đã báo hôm nay (_notified_today).
        for envelope in items[1:]:
            _log(user, kind=envelope['kind_log'], status=TelegramMessageLog.STATUS_SENT,
                 detail=f'(gom chung tin) {_log_headline(text)}', source_type=envelope['kind'],
                 source_id=envelope['source_id'], work_date=_iso_date(envelope.get('work_date')))
    return ok


def _iso_date(value):
    try:
        return date.fromisoformat(value) if value else None
    except ValueError:
        return None


def _group_message(items, row):
    """Một tin cho nhiều phiếu bảo trì cùng công trình + ngày của một người (gửi ngay / đổi lịch / rút)."""
    first = items[0]
    meta = first['meta']
    removed = first['kind_log'] == TelegramMessageLog.KIND_REMOVAL
    spans = []
    for envelope in items:
        msg = envelope['msg']
        shown = msg.get('removed_days') if removed else msg.get('shift_map')
        spans.append(_format_date_ranges(shown or {}) if shown else '')
    same_span = len(set(spans)) == 1
    entries = [{
        'system': envelope['meta'].get('system') or '',
        'batch': envelope['meta'].get('batch') or '',
        'when': '' if same_span else span,
    } for envelope, span in zip(items, spans)]
    if removed:
        event = EVENT_REMOVED
        role = ''
    else:
        events = {e['msg'].get('event') or (EVENT_CHANGED if e['msg'].get('changed') else EVENT_NEW) for e in items}
        event = next(iter(events)) if len(events) == 1 else EVENT_CHANGED
        role = _merge_role(e['msg'].get('role') for e in items)
    people = [e['msg'].get('people') or {} for e in items]
    team = None
    if not removed and any(p.get('team') is not None for p in people):
        names = set()
        for p in people:
            names.update(p.get('team') or [])
        team = sorted(names, key=_name_key)
    lead_name = next((p.get('lead_name') for p in people if p.get('lead_name')), '')
    lead_first = next((e for e in items if e['msg'].get('role') in ('lead', 'both')), None)
    if lead_first is not None:
        path = _lead_path(first['kind'], lead_first['source_id'], lead_first['meta'].get('project_id'))
    else:
        days = sorted((first['msg'].get('shift_map') or {}))
        day = date.fromisoformat(days[0]) if days else timezone.localdate()
        path = _executor_path(first['kind'], meta['executor_source_id'], day)
    tail = []
    for envelope in items:
        msg = envelope['msg']
        extra = list(msg.get('extra_lines') or [])
        removed_days = None if removed else msg.get('removed_days')
        if not (extra or removed_days):
            continue
        name = ' · '.join(bit for bit in (envelope['meta'].get('system'),
                                          f'Đợt {envelope["meta"]["batch"]}' if envelope['meta'].get('batch') else '')
                          if bit)
        tail.append('')
        tail.append(f'<b>{_h(name or "Hệ thống")}</b>')
        tail.extend(line for line in extra if line)
        if removed_days:
            tail.append(f'➖ Rút khỏi: {_h(_format_date_ranges(removed_days))}')
    reasons = {e['msg'].get('reason') for e in items if e['msg'].get('reason')}
    if reasons and (removed or any(e['msg'].get('removed_days') for e in items)):
        tail.append(f'📝 Nguyên nhân: {_h(next(iter(reasons)))}')
    return '\n'.join(_group_lines(
        kind=first['kind'], site=meta.get('site') or '', entries=entries, role=role, url=_abs(row, path),
        dates=spans[0] if same_span else '', event=event, lead_name=lead_name, team=team, tail=tail,
    ))


def notify_staffing_delta(kind, source_id, before, actor_id, reason='', after=None):
    row = get_settings()
    if not row.is_active or not _any_channel(row) or not _enabled(row, kind):
        return {'sent': 0}
    before = before or {}
    if after is None:
        after = _current_snapshot(kind, source_id)
    if before == after:
        return {'sent': 0}
    meta = _meta(kind, source_id)
    if meta is None:
        return {'sent': 0}
    user_ids = set(before) | set(after)
    if meta.get('leader_id'):
        user_ids.add(meta['leader_id'])
    users = {user.id: user for user in User.objects.filter(pk__in=user_ids)}
    lead_recipient_id = _resolve_lead_recipient(users.get(meta.get('leader_id')))
    if lead_recipient_id and lead_recipient_id not in users:
        found = User.objects.filter(pk=lead_recipient_id).first()
        if found is not None:
            users[found.id] = found
    sent_ids = set()
    sent = 0
    leader_name = _person_name(users.get(meta.get('leader_id')))

    def people_for(uid, role, shown):
        """Người phụ trách thấy mọi người trên lưới; người thực hiện thấy ai cùng ngày với mình."""
        if role == 'lead':
            workers = [wid for wid, days in after.items() if days]
        else:
            wanted = set(shown or {})
            workers = [wid for wid, days in after.items() if wanted & set(days or {})]
        return _people_fields(
            me=_self_ids(uid, leader_id=meta.get('leader_id'), lead_recipient_id=lead_recipient_id),
            leader_id=meta.get('leader_id'),
            leader_name=leader_name,
            people=users,
            worker_ids=workers,
        )

    def role_for(uid, new_map):
        return _role_for(
            uid,
            leader_id=meta.get('leader_id'),
            lead_recipient_id=lead_recipient_id,
            is_executor=bool(new_map),
            notify_lead=row.notify_lead,
        ) or 'executor'

    def send(user, msg, *, kind_log, work_date, track):
        """Gửi một thẻ; việc bảo trì đi qua hàng chờ gom (một tin cho nhiều hệ thống cùng công trình + ngày)."""
        if user is None:
            return False
        if kind in GROUP_KINDS and _group_push({
            'user_id': user.id, 'kind': kind, 'source_id': source_id, 'meta': meta, 'msg': msg,
            'kind_log': kind_log, 'work_date': work_date.isoformat() if work_date else '', 'track': track,
        }):
            return True
        role = msg.get('role') or ''
        markup = None
        if role in ('lead', 'both'):
            markup = _task_keyboard(user, [{'kind': kind, 'source_id': source_id, 'role': role}], numbered=False)
        return _deliver(
            row, user, _message_for_person(meta, row, **msg), kind=kind_log, source_type=kind, source_id=source_id,
            work_date=work_date, reply_markup=markup, track=track,
        )

    lead_me = _self_ids(
        lead_recipient_id, leader_id=meta.get('leader_id'), lead_recipient_id=lead_recipient_id,
    ) if lead_recipient_id else set()
    if meta.get('leader_id'):
        lead_me.add(meta['leader_id'])
    # Người phụ trách cùng biết khi thêm / rút / đổi ca người khác (2026-12-17); người sửa lưới là chính họ thì thôi.
    team_lines = []
    if (
        before
        and row.notify_lead
        and row.notify_on_change
        and lead_recipient_id
        and actor_id not in lead_me
    ):
        team_lines = _team_change_lines(before, after, users, lead_me, reason=reason)
    team_reported = False

    for uid in sorted(set(before) | set(after)):
        if uid == actor_id:
            continue
        old_map = before.get(uid) or {}
        new_map = after.get(uid) or {}
        if old_map == new_map:
            continue
        user = users.get(uid)
        role = ''
        shown = {}
        if not new_map:
            if not row.notify_on_change or not row.notify_executor:
                continue
            removed_map = _removed_days(old_map, new_map)
            msg = {'role': 'executor', 'shift_map': {}, 'removed': True, 'removed_days': removed_map,
                   'reason': reason}
            kind_log = TelegramMessageLog.KIND_REMOVAL
            work_day = _first_day(removed_map)
        elif row.notify_executor and (
            (kind == 'incident' and row.incident_immediate)
            or (_sends_immediately(row, kind) and _dates_only_added(old_map, new_map))
        ):
            shown = _assigned_span(old_map, new_map) if kind in ('project', 'construction') else new_map
            role = role_for(uid, new_map)
            msg = {
                'role': role, 'shift_map': shown, 'changed': not _dates_only_added(old_map, new_map),
                'people': people_for(uid, role, shown), 'removed_days': _removed_days(old_map, new_map),
                'reason': reason, 'extra_lines': team_lines if role in ('lead', 'both') else None,
            }
            kind_log = TelegramMessageLog.KIND_IMMEDIATE if not old_map else TelegramMessageLog.KIND_CHANGE
            work_day = _first_day(shown)
        elif old_map and row.notify_on_change and row.notify_executor:
            shown = _assigned_span(old_map, new_map) if kind in ('project', 'construction') else new_map
            role = role_for(uid, new_map)
            msg = {
                'role': role, 'shift_map': shown, 'changed': True, 'people': people_for(uid, role, shown),
                'removed_days': _removed_days(old_map, new_map), 'reason': reason,
                'extra_lines': team_lines if role in ('lead', 'both') else None,
            }
            kind_log = TelegramMessageLog.KIND_CHANGE
            work_day = _first_day(shown)
        else:
            continue
        # Tin «rút khỏi phân công» là bằng chứng đã báo: không dọn.
        if send(user, msg, kind_log=kind_log, work_date=work_day,
                track=kind_log != TelegramMessageLog.KIND_REMOVAL):
            sent += 1
            sent_ids.add(uid)
            if role in ('lead', 'both') and team_lines:
                team_reported = True

    grid_changed = before != after
    lead_now = kind == 'incident' and row.incident_immediate and grid_changed
    if _sends_immediately(row, kind) and grid_changed and not before:
        lead_now = True
    lead_team = bool(team_lines) and not team_reported and not (lead_me & sent_ids)
    if (
        (lead_now or lead_team)
        and row.notify_lead
        and lead_recipient_id
        and lead_recipient_id != actor_id
        and (lead_team or lead_recipient_id not in sent_ids)
    ):
        union = {}
        for shift_map in after.values():
            union.update(shift_map)
        today_iso = timezone.localdate().isoformat()
        upcoming = {iso: shift for iso, shift in union.items() if iso >= today_iso}
        msg = {
            'role': 'lead', 'shift_map': (upcoming or union) if team_lines else union, 'changed': bool(before),
            'people': people_for(lead_recipient_id, 'lead', union),
            'event': EVENT_TEAM if team_lines else None, 'extra_lines': team_lines or None,
        }
        lead_user = users.get(lead_recipient_id)
        if send(lead_user, msg,
                kind_log=TelegramMessageLog.KIND_IMMEDIATE if not before else TelegramMessageLog.KIND_CHANGE,
                work_date=_first_day(union), track=True):
            sent += 1
    return {'sent': sent}


LINK_TTL_SECONDS = 24 * 3600
_LINK_RANDOM_LEN = 12
_LINK_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'


def _link_code_issued_at(code):
    """Mã = 12 ký tự ngẫu nhiên + giờ tạo (hex). Mã đời cũ không có giờ tạo → coi như hết hạn."""
    code = code or ''
    if len(code) != _LINK_RANDOM_LEN + 8:
        return None
    try:
        return int(code[_LINK_RANDOM_LEN:], 16)
    except ValueError:
        return None


def link_code_valid(code, now=None):
    issued = _link_code_issued_at(code)
    if issued is None:
        return False
    now = int((now or timezone.now()).timestamp())
    return 0 <= now - issued <= LINK_TTL_SECONDS


def ensure_link_code(user, *, renew=False):
    """Mã /start dùng một lần, hết hạn sau 24 giờ. Mã còn hạn thì giữ (mở lại link không đổi mã)."""
    if not renew and link_code_valid(user.telegram_link_code):
        return user.telegram_link_code
    stamp = format(int(timezone.now().timestamp()), '08x')
    for _attempt in range(5):
        code = ''.join(secrets.choice(_LINK_ALPHABET) for _ in range(_LINK_RANDOM_LEN)) + stamp
        if User.objects.filter(telegram_link_code=code).exists():
            continue
        user.telegram_link_code = code
        user.save(update_fields=['telegram_link_code', 'updated_at'])
        return code
    raise RuntimeError('Không tạo được mã liên kết')


def can_manage_link(actor, target):
    """Ai được lấy link / tạo mã / gỡ / gửi thử liên kết Telegram cho `target` (UserViewSet.telegram).

    Telegram đã liên kết là nơi nhận mật khẩu tạm của «Quên mật khẩu» (password_reset: Telegram của tài khoản,
    không có thì của hồ sơ nó trỏ tới). Ai gắn được Telegram của mình vào một tài khoản thì chiếm được tài khoản đó
    (2026-11-28: HR từng làm được với tài khoản admin). Nên:
    - admin: mọi người;
    - người có quyền Sửa trên Nhân viên / Quản trị viên: chỉ bản ghi vai trò technician (cùng luật
      UserSerializer.validate) mà không có tài khoản đăng nhập vai trò khác technician trỏ tới (hồ sơ của
      admin / quản lý… chỉ admin liên kết);
    - còn lại: không (kể cả chỉ xem link — link chứa mã dùng được ngay).
    """
    from app.constants import UserRole
    from app.permissions import user_has_module_action

    if actor is None or not getattr(actor, 'is_authenticated', False) or target is None:
        return False
    if getattr(actor, 'role', None) == UserRole.ADMIN:
        return True
    if not (
        user_has_module_action(actor, 'hr_employees', 'edit')
        or user_has_module_action(actor, 'users_admin', 'edit')
    ):
        return False
    if target.role != UserRole.TECHNICIAN:
        return False
    return not User.objects.filter(staff_profile_id=target.pk).exclude(role=UserRole.TECHNICIAN).exists()


def link_status(user, *, show_link=True):
    """Trạng thái liên kết. `show_link=False` (người không được quản lý liên kết) → không trả mã / link."""
    row = get_settings()
    username = (row.bot_username or '').strip().lstrip('@')
    code = user.telegram_link_code if show_link and link_code_valid(user.telegram_link_code) else ''
    issued = _link_code_issued_at(code)
    start_url = f'https://t.me/{username}?start={code}' if username and code else ''
    return {
        'linked': bool(user.telegram_chat_id),
        'username': user.telegram_username or '',
        'start_url': start_url,
        'link_expires_at': (
            datetime.fromtimestamp(issued + LINK_TTL_SECONDS, tz=timezone.get_current_timezone()).isoformat()
            if issued else None
        ),
        'bot_username': username,
        'bot_ready': bool(username and bot_token(row)),
        'can_manage': bool(show_link),
    }


def prepare_link(user):
    if getattr(user, 'is_terminated', False) or (user.status or '') != 'active':
        raise RuntimeError('Nhân viên không còn hoạt động, không liên kết Telegram')
    row = get_settings()
    if not (bot_token(row) and (row.bot_username or '').strip()):
        raise RuntimeError('Chưa cấu hình bot ở Hệ thống → Telegram (lưu token rồi bấm Kiểm tra bot)')
    ensure_link_code(user)
    user.refresh_from_db(fields=['telegram_link_code', 'telegram_chat_id', 'telegram_username'])
    return link_status(user)


def _notify_unlinked(row, chat_id, user, reason):
    if not chat_id:
        return
    try:
        send_text(row, chat_id, f'Telegram này đã được gỡ khỏi {user.full_name or user.username}: {reason}')
    except Exception:
        logger.warning('telegram unlink notice failed user=%s', user.id, exc_info=True)


def unlink_user(user, *, reason='Gỡ liên kết trên trang Nhân viên.', notify=True):
    """Gỡ chat Telegram và hủy mã liên kết đang chờ."""
    old_chat = user.telegram_chat_id
    User.objects.filter(pk=user.pk).update(telegram_chat_id=None, telegram_username='', telegram_link_code=None)
    user.telegram_chat_id = None
    user.telegram_username = ''
    user.telegram_link_code = None
    if old_chat and notify:
        row = get_settings()
        if bot_token(row):
            _notify_unlinked(row, old_chat, user, reason)
    return link_status(user)


def send_test(user):
    row = get_settings()
    if not bot_token(row):
        raise RuntimeError('Chưa có token bot')
    if not user.telegram_chat_id:
        raise RuntimeError('Nhân viên chưa liên kết Telegram')
    text = (
        'Tin thử từ hệ thống bảo trì.\n'
        f'Xin chào {_h(user.full_name or user.username)}. Liên kết Telegram đã hoạt động.'
    )
    ok = _deliver(row, user, text, kind=TelegramMessageLog.KIND_TEST)
    if not ok:
        last = TelegramMessageLog.objects.filter(user=user, kind=TelegramMessageLog.KIND_TEST).order_by('-id').first()
        detail = last.detail if last else 'Không gửi được'
        raise RuntimeError(detail)
    return {'detail': 'Đã gửi tin thử'}


def _start_code(text):
    text = (text or '').strip()
    if not text.startswith('/start'):
        return None
    rest = text[6:].strip()
    if rest.startswith('@'):
        parts = rest.split(maxsplit=1)
        rest = parts[1].strip() if len(parts) > 1 else ''
    return rest


def handle_start_message(row, message):
    """/start <mã> từ trang Nhân viên: gắn chat với nhân viên. True nếu đã liên kết.

    Mã dùng một lần và hết hạn sau 24 giờ, nên link cũ bị lộ không gắn được Telegram lạ vào nhân viên.
    """
    code = _start_code(message.get('text') or '')
    if code is None:
        return False
    chat = message.get('chat') or {}
    if chat.get('type') not in (None, 'private'):
        return False
    chat_id = chat.get('id')
    username = (chat.get('username') or message.get('from', {}).get('username') or '')[:64]

    def reply(text):
        try:
            send_text(row, chat_id, text)
        except Exception:
            logger.warning('telegram start reply failed', exc_info=True)

    if not code:
        reply('Mở liên kết từ trang Nhân viên để gắn tài khoản.')
        return False
    user = User.objects.filter(telegram_link_code=code).first()
    if user is None or not link_code_valid(code):
        reply('Mã liên kết đã hết hạn hoặc đã dùng. Bấm «Liên kết Telegram» trên trang Nhân viên để lấy link mới.')
        return False
    if getattr(user, 'is_terminated', False) or (user.status or '') != 'active':
        reply('Nhân viên này không còn hoạt động.')
        return False
    old_chat = user.telegram_chat_id
    for other in User.objects.filter(telegram_chat_id=chat_id).exclude(pk=user.pk):
        User.objects.filter(pk=other.pk).update(telegram_chat_id=None, telegram_username='')
    user.telegram_chat_id = chat_id
    user.telegram_username = username
    user.telegram_link_code = None
    user.save(update_fields=['telegram_chat_id', 'telegram_username', 'telegram_link_code', 'updated_at'])
    if old_chat and old_chat != chat_id:
        _notify_unlinked(row, old_chat, user, 'tài khoản vừa được liên kết với một Telegram khác.')
    reply(f'Đã liên kết với {user.full_name or user.username}. Bạn sẽ nhận tin phân công tại đây.')
    return True


POLLER_KEY = 'tg:poller:alive'
POLLER_TTL = 90


def mark_poller_alive():
    try:
        cache.set(POLLER_KEY, 1, POLLER_TTL)
        # django-redis nuốt lỗi (IGNORE_EXCEPTIONS): đọc lại mới biết Redis có ghi được không.
        if not cache.get(POLLER_KEY):
            logger.warning('telegram poller heartbeat not stored: Redis không ghi được → telegram_tick sẽ gọi '
                           'getUpdates song song, poller bị Telegram ngắt (409) và nút bấm chậm tới ~1 phút')
    except Exception:
        logger.warning('telegram poller heartbeat failed', exc_info=True)


def _poller_alive():
    try:
        return bool(cache.get(POLLER_KEY))
    except Exception:
        return False


def poll_once(timeout=0, *, from_poller=False):
    """Nhận update khi chưa đặt webhook. Đã đặt webhook thì Telegram đẩy update về /api/telegram/webhook/.

    timeout > 0 = long polling (lệnh telegram_poll). Khi lệnh đó đang chạy, telegram_tick bỏ qua bước này.
    """
    from app.services.telegram_actions import ALLOWED_UPDATES, handle_update

    if not from_poller and _poller_alive():
        return {'handled': 0, 'mode': 'poller'}
    row = get_settings()
    token = bot_token(row)
    if not token:
        return {'handled': 0, 'mode': 'no_token'}
    try:
        body = telegram_api(token, 'getUpdates', {
            'offset': int(row.update_offset or 0),
            'timeout': int(timeout),
            'allowed_updates': ALLOWED_UPDATES,
        }, timeout=int(timeout) + 5 if timeout else 15)
    except TelegramNetworkError as exc:
        # Đứt mạng / Telegram cắt kết nối long polling: thử lại sau vài giây, không cần traceback.
        return {'handled': 0, 'mode': 'network', 'error': str(exc)}
    except RuntimeError as exc:
        # Webhook đang bật, hoặc một tiến trình khác đang long polling: không phải lỗi.
        if 'webhook is active' in str(exc):
            return {'handled': 0, 'mode': 'webhook'}
        if 'terminated by other getUpdates' in str(exc):
            return {'handled': 0, 'mode': 'conflict'}
        raise
    handled = 0
    next_offset = int(row.update_offset or 0)
    for update in body.get('result') or []:
        next_offset = int(update.get('update_id') or next_offset) + 1
        if handle_update(row, update):
            handled += 1
    if next_offset != int(row.update_offset or 0):
        row.update_offset = next_offset
        row.save(update_fields=['update_offset', 'updated_at'])
    return {'handled': handled}


def tick():
    polled = {'handled': 0}
    digest = {'sent': 0, 'reason': 'skipped'}
    errors = []
    try:
        polled = poll_once()
    except Exception as exc:
        logger.exception('telegram poll failed')
        errors.append(f'Nhận tin bot: {exc}')
    if polled.get('mode') == 'network':
        errors.append(f'Nhận tin bot: {polled.get("error")}')
    try:
        digest = run_due_digest()
    except Exception as exc:
        logger.exception('telegram digest failed')
        errors.append(f'Gửi việc theo giờ: {exc}')
    try:
        # Bản Cài đặt OT tương lai tới ngày áp dụng → giờ hành chính của Lịch công tác cập nhật theo.
        from app.services.ot_policy import sync_work_schedule
        sync_work_schedule()
    except Exception:
        logger.exception('ot policy work-hours sync failed')
    try:
        from app.services.telegram_photos import close_expired
        close_expired()
    except Exception:
        logger.exception('telegram photo session sweep failed')
    try:
        flush_groups()
    except Exception:
        logger.exception('telegram group flush failed')
    try:
        from app.services.telegram_reminders import run_due as reminders_run_due
        reminders_run_due()
    except Exception as exc:
        logger.exception('telegram reminders failed')
        errors.append(f'Nhắc việc: {exc}')
    watch = {'sent': 0, 'reason': 'skipped'}
    try:
        from app.services.telegram_watch import dispatch_due
        watch = dispatch_due()
    except Exception as exc:
        logger.exception('telegram watch dispatch failed')
        errors.append(f'Tin giám sát: {exc}')
    overtime = {}
    try:
        from app.services.telegram_overtime import run_due_and_notify
        overtime = run_due_and_notify()
    except Exception as exc:
        logger.exception('overtime session sweep failed')
        errors.append(f'Phiên OT: {exc}')
    reminders = {'sent': 0, 'reason': 'skipped'}
    try:
        from app.services.warehouse_notify import run_due_reminders
        reminders = run_due_reminders()
    except Exception as exc:
        logger.exception('telegram warehouse reminder failed')
        errors.append(f'Nhắc trả công cụ - dụng cụ: {exc}')
    cleanup = {}
    try:
        from app.services.telegram_cleanup import run_due as cleanup_run_due
        cleanup = cleanup_run_due()
    except Exception as exc:
        logger.exception('telegram cleanup failed')
        errors.append(f'Dọn tin: {exc}')
    invites = {}
    try:
        # Thiệp mời: gửi nốt thiệp chờ, nhắc xác nhận / nhắc sự kiện, báo ban tổ chức (kiểm bảng bên trong)
        from app.services.invite_telegram import run_due as invite_run_due
        invites = invite_run_due()
    except Exception as exc:
        logger.exception('invite telegram run failed')
        errors.append(f'Thiệp mời: {exc}')
    announcements = {}
    try:
        # Thông báo nghỉ lễ: gửi nốt lượt chờ, nhắc HR trước dịp lễ chưa có thông báo (kiểm bảng bên trong)
        from app.services.announce_share import run_due as announce_run_due
        announcements = announce_run_due()
    except Exception as exc:
        logger.exception('announcement telegram run failed')
        errors.append(f'Thông báo: {exc}')
    greetings = {}
    try:
        # Thiệp chúc mừng: tạo + gửi thiệp tự động tới giờ, thiệp tuyên dương đã hẹn (kiểm bảng bên trong)
        from app.services.greetings import run_due as greetings_run_due
        greetings = greetings_run_due()
    except Exception as exc:
        logger.exception('greeting run failed')
        errors.append(f'Thiệp chúc mừng: {exc}')
    work_report = {}
    try:
        # Báo cáo tổng hợp tuần / tháng tự gửi cho lãnh đạo (kiểm bảng bên trong)
        from app.services.work_report_bot import run_due as work_report_run_due
        work_report = work_report_run_due()
    except Exception as exc:
        logger.exception('work report bot run failed')
        errors.append(f'Báo cáo tổng hợp: {exc}')
    travel_allowance = {}
    try:
        # Phiếu công tác tuần tự gửi cho từng nhân viên (kiểm bảng bên trong)
        from app.services.travel_allowance_bot import run_due as travel_allowance_run_due
        travel_allowance = travel_allowance_run_due()
    except Exception as exc:
        logger.exception('travel allowance bot run failed')
        errors.append(f'Công tác phí: {exc}')
    return {
        'poll': polled, 'digest': digest, 'watch': watch, 'reminders': reminders,
        'travel_allowance': travel_allowance,
        'overtime': overtime, 'invites': invites, 'announcements': announcements, 'greetings': greetings,
        'work_report': work_report, 'cleanup': cleanup, 'errors': errors,
    }
