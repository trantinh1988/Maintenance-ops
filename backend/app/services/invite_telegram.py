"""Thiệp mời — gửi qua bot (Telegram hoặc Zalo), nhắc, báo ban tổ chức (GĐ2, người dùng chốt 2026-11-25).

- Gửi thiệp: chỉ khách nội bộ (hồ sơ nhân viên) đã liên kết bot — chính hồ sơ hoặc tài khoản đăng nhập trỏ tới
  hồ sơ (`staff_profile`). Mỗi người nhận ở kênh của mình (`messaging.channel_of`); `sent_channel` ghi đúng kênh
  đã gửi (telegram | zalo | manual — 2026-12-04, trước đó luôn ghi telegram). Tin = lời mời + link riêng, KHÔNG có nút trả lời (khách xác nhận trên thiệp).
  Khách ngoài: nhân sự «Copy lời mời» gửi Zalo / email (`manual_message`), đánh dấu «Gửi tay».
- Gửi chạy nền: đánh dấu guest.send_status='queued' rồi một luồng gửi lần lượt (giãn 0,06 giây);
  `run_due` (telegram_tick mỗi phút) gửi nốt khách còn 'queued' (tiến trình chết giữa chừng).
- Nhắc tự động (theo cài đặt của từng sự kiện, chỉ 08:00–20:00): người chưa xác nhận `remind_rsvp_days`
  ngày trước hạn xác nhận; người tham dự `remind_event_days` ngày trước giờ đón khách. Mỗi người một lần.
- Báo ban tổ chức (`notify_user_ids`, mặc định người tạo + HR): phản hồi mới gom mỗi lượt (chờ 2 phút sau
  phản hồi đầu để gộp), tóm tắt mỗi sáng 07:30 khi thiệp đang mở.
- Mọi lỗi gửi ghi TelegramMessageLog (kind `event`) + guest.send_error, không làm hỏng thao tác khác.
"""
import html
import logging
import threading
import time
from datetime import time as dtime, timedelta

from django.db import close_old_connections, connection
from django.utils import timezone

logger = logging.getLogger(__name__)

RUN_INLINE = False  # test: gửi ngay trong request
SEND_GAP_SECONDS = 0.06
QUIET_START = dtime(20, 0)
QUIET_END = dtime(8, 0)
SUMMARY_AT = dtime(7, 30)
RSVP_GROUP_SECONDS = 120
MAX_NOTIFY_USERS = 20


def tables_ready():
    from app.models import InviteGuest

    try:
        with connection.cursor() as cursor:
            cols = {c.name for c in connection.introspection.get_table_description(cursor, InviteGuest._meta.db_table)}
    except Exception:
        return False
    return 'send_status' in cols


# ---------------------------------------------------------------- người nhận
def chat_user(person):
    """User đã liên kết bot (Telegram hoặc Zalo — gửi theo kênh của họ, services/messaging.send_to) đại diện cho `person`
    (chính nó, hồ sơ của tài khoản, hoặc tài khoản của hồ sơ)."""
    from app.models import User
    from app.services.messaging import is_linked

    if person is None:
        return None
    if is_linked(person):
        return person
    if getattr(person, 'staff_profile_id', None):
        linked = User.objects.filter(pk=person.staff_profile_id)
    else:
        linked = User.objects.filter(staff_profile_id=person.id)
    for candidate in linked.filter(status='active', is_terminated=False):
        if is_linked(candidate):
            return candidate
    return None


def guest_chat_user(guest):
    if not guest.staff_id or guest.staff is None:
        return None
    return chat_user(guest.staff)


def default_notify_ids(creator):
    from app.models import User

    ids = [creator.id] if creator is not None and getattr(creator, 'pk', None) else []
    for uid in User.objects.filter(role='hr', status='active', is_terminated=False).values_list('id', flat=True):
        if uid not in ids:
            ids.append(uid)
    return ids[:MAX_NOTIFY_USERS]


def clean_notify_ids(value):
    from app.models import User

    if value in (None, ''):
        return []
    if not isinstance(value, list) or len(value) > MAX_NOTIFY_USERS:
        raise ValueError(f'Người nhận báo cáo tối đa {MAX_NOTIFY_USERS} người.')
    ids = []
    for v in value:
        try:
            ids.append(int(v))
        except (TypeError, ValueError):
            raise ValueError('Người nhận báo cáo không hợp lệ.')
    found = set(User.objects.filter(pk__in=ids).values_list('id', flat=True))
    return [i for i in dict.fromkeys(ids) if i in found]


# ---------------------------------------------------------------- nội dung tin
def _e(text):
    return html.escape(str(text or ''), quote=False)


def _when(event):
    if not event.start_at:
        return ''
    local = timezone.localtime(event.start_at)
    wd = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ Nhật'][local.weekday()]
    return f'{local:%H:%M} · {wd}, {local:%d/%m/%Y}'


def _guest_name(guest):
    return ' '.join(x for x in (guest.salutation, guest.name) if x)


def _deadline(event):
    return timezone.localtime(event.rsvp_deadline).strftime('%H:%M %d/%m/%Y') if event.rsvp_deadline else ''


def invite_message(event, guest, *, plain=False):
    """Tin mời. plain=True: bản chữ thường để nhân sự copy gửi Zalo / email."""
    from app.services.invite_events import guest_url

    content = event.content or {}
    intro = (content.get('tagline') or content.get('intro') or '').strip()
    if len(intro) > 220:
        intro = intro[:217].rstrip() + '…'
    place = ', '.join(x for x in (event.venue, event.address) if x)
    deadline = _deadline(event)
    if plain:
        lines = [f'Kính gửi {_guest_name(guest)},', '', f'Trân trọng kính mời {_guest_name(guest)} tới dự {event.title}.']
        if intro:
            lines.append(intro)
        lines.append('')
        if event.start_at:
            lines.append(f'Thời gian: {_when(event)}')
        if place:
            lines.append(f'Địa điểm: {place}')
        if event.dress_code:
            lines.append(f'Trang phục: {event.dress_code}')
        lines += ['', f'Thiệp mời và xác nhận tham dự{f" (trước {deadline})" if deadline else ""}:', guest_url(guest)]
        return '\n'.join(lines)
    lines = [f'💌 <b>Thiệp mời · {_e(event.title)}</b>', '', f'Kính gửi <b>{_e(_guest_name(guest))}</b>,']
    if intro:
        lines.append(_e(intro))
    lines.append('')
    if event.start_at:
        lines.append(f'🗓️ {_e(_when(event))}')
    if place:
        lines.append(f'📍 {_e(place)}')
    if event.dress_code:
        lines.append(f'👔 {_e(event.dress_code)}')
    if guest.table_no and (content.get('show') or {}).get('seat', True):
        lines.append(f'🪑 {_e(content.get("seat_label") or "Bàn số")} {_e(guest.table_no)}')
    lines += ['', f'Mời mở thiệp và xác nhận tham dự{f" trước <b>{_e(deadline)}</b>" if deadline else ""}:', guest_url(guest)]
    return '\n'.join(lines)


def rsvp_reminder_message(event, guest):
    from app.services.invite_events import guest_url

    return '\n'.join([
        f'⏰ <b>Nhắc xác nhận tham dự · {_e(event.title)}</b>', '',
        f'{_e(_guest_name(guest))} ơi, ban tổ chức chưa nhận được xác nhận của bạn.',
        f'Hạn xác nhận: <b>{_e(_deadline(event))}</b>' if event.rsvp_deadline else '',
        '', 'Mở thiệp để xác nhận:', guest_url(guest),
    ]).replace('\n\n\n', '\n\n')


def event_reminder_message(event, guest):
    from app.services.invite_events import guest_url

    days = (timezone.localtime(event.start_at).date() - timezone.localdate()).days if event.start_at else 0
    when = 'Hôm nay' if days <= 0 else ('Ngày mai' if days == 1 else f'Còn {days} ngày')
    place = ', '.join(x for x in (event.venue, event.address) if x)
    lines = [f'🎉 <b>{when}: {_e(event.title)}</b>', '', f'Hẹn gặp {_e(_guest_name(guest))}!']
    if event.start_at:
        lines.append(f'🗓️ {_e(_when(event))}')
    if place:
        lines.append(f'📍 {_e(place)}')
    if event.map_url:
        lines.append(f'Chỉ đường: {event.map_url}')
    lines += ['', 'Thiệp & mã check-in của bạn:', guest_url(guest)]
    return '\n'.join(lines)


# ---------------------------------------------------------------- gửi
def _settings():
    from app.services.telegram_service import get_settings

    from app.services.messaging import any_channel

    row = get_settings()
    return row if (row.is_active and any_channel(row)) else None


def can_deliver():
    try:
        return _settings() is not None
    except Exception:
        return False


def _log(user, status, detail, guest=None, event=None):
    from app.models import TelegramMessageLog
    from app.services.telegram_service import _log as tg_log

    try:
        tg_log(user, kind=TelegramMessageLog.KIND_EVENT, status=status, detail=detail,
               source_type='invite', source_id=getattr(event or getattr(guest, 'event', None), 'pk', None))
    except Exception:
        logger.warning('invite telegram log failed', exc_info=True)


BOT_CHANNELS = ('telegram', 'zalo')


def _send(row, user, text):
    """Gửi theo kênh của người nhận (Telegram / Zalo). Trả kênh đã gửi. Lỗi → RuntimeError."""
    from app.services.messaging import CHANNEL_ZALO, send_to

    result = send_to(user, text, parse_mode='HTML', kind='event')
    return CHANNEL_ZALO if (isinstance(result, dict) and result.get('channel') == CHANNEL_ZALO) else 'telegram'


def guest_channel(guest):
    """Kênh bot sẽ dùng cho khách nội bộ này: 'telegram' | 'zalo' | None."""
    from app.services.messaging import channel_of

    target = guest_chat_user(guest)
    return channel_of(target) if target is not None else None


def plan_send(event, *, guest_ids=None, departments=None, resend=False):
    """Phân loại khách cho hộp «Gửi qua bot»: gửi được / đã gửi / chưa liên kết bot (khách ngoài, chưa liên kết
    Telegram lẫn Zalo). Đã gửi = gửi qua bot (Telegram hoặc Zalo); «Gửi tay» vẫn được gửi bot."""
    qs = event.guests.select_related('staff')
    if guest_ids is not None:
        qs = qs.filter(pk__in=list(guest_ids))
    elif departments:
        wanted = {' '.join(str(d).split()).casefold() for d in departments}
        qs = [g for g in qs.filter(staff__isnull=False) if ' '.join((g.staff.department or '').split()).casefold() in wanted]
    else:
        qs = qs.filter(staff__isnull=False)
    send, already, missing = [], [], []
    for g in qs:
        target = guest_chat_user(g)
        if target is None:
            missing.append(g)
        elif g.sent_channel in BOT_CHANNELS and g.send_status == 'sent' and not resend:
            already.append(g)
        else:
            send.append(g)
    return send, already, missing


def queue_send(guests):
    from app.models import InviteGuest

    ids = [g.pk for g in guests]
    if not ids:
        return 0
    InviteGuest.objects.filter(pk__in=ids).update(send_status='queued', send_error='')
    if RUN_INLINE:
        process_queue(ids)
    else:
        threading.Thread(target=_thread_run, args=(ids,), daemon=False, name='invite-send').start()
    return len(ids)


def _thread_run(ids):
    try:
        process_queue(ids)
    except Exception:
        logger.exception('invite send thread failed')
    finally:
        close_old_connections()
        connection.close()


def process_queue(ids=None):
    """Gửi các khách đang 'queued' (theo ids, hoặc mọi khách đang chờ). Nhận việc bằng update queued → sending
    nên luồng gửi và vòng định kỳ chạy cùng lúc cũng không gửi trùng."""
    from app.models import InviteGuest

    row = _settings()
    qs = InviteGuest.objects.filter(send_status='queued')
    if ids is not None:
        qs = qs.filter(pk__in=ids)
    sent = 0
    for guest_id in list(qs.values_list('pk', flat=True)):
        claimed = InviteGuest.objects.filter(pk=guest_id, send_status='queued').update(send_status='sending')
        if not claimed:
            continue
        guest = InviteGuest.objects.select_related('event', 'staff').get(pk=guest_id)
        target = guest_chat_user(guest)
        now = timezone.now()
        if row is None or target is None:
            reason = 'Bot nhắn tin đang tắt' if row is None else 'Chưa liên kết Telegram / Zalo'
            InviteGuest.objects.filter(pk=guest_id).update(send_status='failed', send_error=reason)
            _log(target or guest.staff, 'skipped', f'Thiệp {guest.event.title}: {reason}', guest)
            continue
        try:
            channel = _send(row, target, invite_message(guest.event, guest))
        except Exception as exc:
            msg = str(exc)[:200] or 'Lỗi gửi'
            InviteGuest.objects.filter(pk=guest_id).update(send_status='failed', send_error=msg)
            _log(target, 'failed', f'Thiệp {guest.event.title}: {msg}', guest)
            continue
        InviteGuest.objects.filter(pk=guest_id).update(
            send_status='sent', send_error='', sent_at=now, sent_channel=channel or 'telegram', send_count=guest.send_count + 1,
        )
        _log(target, 'sent', f'Thiệp {guest.event.title}' + (' (Zalo)' if channel == 'zalo' else ''), guest)
        sent += 1
        if SEND_GAP_SECONDS and not RUN_INLINE:
            time.sleep(SEND_GAP_SECONDS)
    return sent


def mark_manual(guest, undo=False):
    from app.models import InviteGuest

    if undo:
        if guest.sent_channel == 'manual':
            InviteGuest.objects.filter(pk=guest.pk).update(sent_channel='', sent_at=None, send_status='')
    else:
        InviteGuest.objects.filter(pk=guest.pk).update(
            sent_channel='manual', sent_at=timezone.now(), send_status='sent', send_error='', send_count=guest.send_count + 1,
        )
    guest.refresh_from_db()
    return guest


def pending_reminders(event):
    """Khách nội bộ chưa xác nhận, đã liên kết bot (nút «Nhắc N người»)."""
    out = []
    for g in event.guests.select_related('staff').filter(rsvp='pending', staff__isnull=False):
        target = guest_chat_user(g)
        if target is not None:
            out.append((g, target))
    return out


def send_rsvp_reminders(event, pairs=None):
    from app.models import InviteGuest

    row = _settings()
    if row is None:
        return 0
    sent = 0
    for guest, target in (pairs if pairs is not None else pending_reminders(event)):
        try:
            _send(row, target, rsvp_reminder_message(event, guest))
        except Exception as exc:
            _log(target, 'failed', f'Nhắc xác nhận {event.title}: {exc}', guest)
            continue
        InviteGuest.objects.filter(pk=guest.pk).update(reminded_rsvp_at=timezone.now())
        _log(target, 'sent', f'Nhắc xác nhận {event.title}', guest)
        sent += 1
    return sent


# ---------------------------------------------------------------- báo ban tổ chức
FOOD = {'veg': 'chay'}


def _rsvp_line(g):
    mark = '✅' if g.rsvp == 'yes' else ('❌' if g.rsvp == 'no' else '•')
    extra = []
    a = g.rsvp_answers or {}
    if g.rsvp == 'yes' and a.get('plus'):
        extra.append(f'+{a["plus"]} người')
    if a.get('food') in FOOD:
        extra.append(FOOD[a['food']])
    who = _guest_name(g) + (f' ({g.company})' if g.company else '')
    line = f'{mark} {_e(who)}' + (f' · {_e(", ".join(extra))}' if extra else '')
    if g.rsvp_note:
        line += f'\n   “{_e(g.rsvp_note[:120])}”'
    return line


def _totals_line(event):
    from app.services.invite_events import guest_stats

    s = guest_stats([event.pk]).get(event.pk) or {}
    return (f'Tổng: <b>{s.get("yes", 0)}</b> tham dự ({s.get("people", 0)} người) · {s.get("no", 0)} không · '
            f'{s.get("pending", 0)} chưa trả lời · {s.get("total", 0) - s.get("viewed", 0)} chưa mở thiệp')


def _app_link(row, event):
    base = (getattr(row, 'app_base_url', '') or '').rstrip('/')
    return f'{base}/events?id={event.pk}' if base else ''


def notify_targets(event):
    from app.models import User

    out, seen = [], set()
    for person in User.objects.filter(pk__in=list(event.notify_user_ids or []), status='active', is_terminated=False):
        target = chat_user(person)
        if target is not None and target.pk not in seen:
            seen.add(target.pk)
            out.append(target)
    return out


def _broadcast(row, event, text):
    sent = 0
    for target in notify_targets(event):
        try:
            _send(row, target, text)
            sent += 1
            _log(target, 'sent', f'Báo cáo thiệp {event.title}', event=event)
        except Exception as exc:
            _log(target, 'failed', f'Báo cáo thiệp {event.title}: {exc}', event=event)
    return sent


def notify_new_rsvps(row, event, now):
    """Gom phản hồi mới từ lần báo trước; chờ RSVP_GROUP_SECONDS sau phản hồi đầu để gộp."""
    from app.models import InviteEvent

    since = event.rsvp_notified_until or event.created_at
    fresh = list(event.guests.filter(rsvp_at__gt=since).order_by('rsvp_at'))
    if not fresh or (now - fresh[0].rsvp_at).total_seconds() < RSVP_GROUP_SECONDS:
        return 0
    lines = [f'📬 <b>{_e(event.title)}</b>: {len(fresh)} phản hồi mới', '']
    lines += [_rsvp_line(g) for g in fresh[:15]]
    if len(fresh) > 15:
        lines.append(f'… và {len(fresh) - 15} phản hồi khác')
    lines += ['', _totals_line(event)]
    link = _app_link(row, event)
    if link:
        lines.append(f'Danh sách khách: {link}')
    InviteEvent.objects.filter(pk=event.pk).update(rsvp_notified_until=fresh[-1].rsvp_at)
    return _broadcast(row, event, '\n'.join(lines))


def daily_summary(row, event, today):
    from app.models import InviteEvent

    InviteEvent.objects.filter(pk=event.pk).update(summary_sent_on=today)
    lines = [f'☀️ <b>Tóm tắt sáng nay · {_e(event.title)}</b>', '', _totals_line(event)]
    if event.rsvp_deadline:
        lines.append(f'Hạn xác nhận: {_e(_deadline(event))}')
    if event.start_at:
        lines.append(f'Sự kiện: {_e(_when(event))}')
    link = _app_link(row, event)
    if link:
        lines.append(f'Danh sách khách: {link}')
    return _broadcast(row, event, '\n'.join(lines))


# ---------------------------------------------------------------- vòng định kỳ (telegram_tick)
def _quiet(local_time):
    return local_time >= QUIET_START or local_time < QUIET_END


def run_due(now=None):
    """Gọi mỗi phút từ telegram_tick. Trả số tin theo loại."""
    from app.models import InviteEvent, InviteGuest
    from app.services.invite_events import event_state

    if not tables_ready():
        return {'reason': 'not_migrated'}
    now = now or timezone.now()
    out = {'queued': 0, 'rsvp_remind': 0, 'event_remind': 0, 'report': 0, 'summary': 0}
    if InviteGuest.objects.filter(send_status='queued').exists():
        out['queued'] = process_queue()
    row = _settings()
    if row is None:
        out['reason'] = 'bot_off'
        return out
    local = timezone.localtime(now)
    today = local.date()
    for event in InviteEvent.objects.filter(is_active=True):
        if event_state(event, now) != 'open':
            continue
        try:
            out['report'] += notify_new_rsvps(row, event, now)
            if event.daily_summary and local.time() >= SUMMARY_AT and event.summary_sent_on != today \
                    and (not event.start_at or timezone.localtime(event.start_at).date() >= today):
                out['summary'] += daily_summary(row, event, today)
            if _quiet(local.time()):
                continue
            if event.remind_rsvp_days and event.rsvp_deadline and \
                    event.rsvp_deadline - timedelta(days=event.remind_rsvp_days) <= now < event.rsvp_deadline:
                pairs = [(g, t) for g, t in pending_reminders(event) if g.reminded_rsvp_at is None]
                out['rsvp_remind'] += send_rsvp_reminders(event, pairs)
            if event.remind_event_days and event.start_at and \
                    event.start_at - timedelta(days=event.remind_event_days) <= now < event.start_at:
                for g in event.guests.select_related('staff').filter(rsvp='yes', staff__isnull=False, reminded_event_at__isnull=True):
                    target = guest_chat_user(g)
                    if target is None:
                        continue
                    try:
                        _send(row, target, event_reminder_message(event, g))
                    except Exception as exc:
                        _log(target, 'failed', f'Nhắc sự kiện {event.title}: {exc}', g)
                        continue
                    InviteGuest.objects.filter(pk=g.pk).update(reminded_event_at=now)
                    _log(target, 'sent', f'Nhắc sự kiện {event.title}', g)
                    out['event_remind'] += 1
        except Exception:
            logger.exception('invite run_due failed event=%s', event.pk)
    return out


# ---------------------------------------------------------------- check-in khách VIP (GĐ3)
def _vip_message(guest):
    event = guest.event
    who = _guest_name(guest) + (f' ({guest.company})' if guest.company else '')
    at = timezone.localtime(guest.checkin_at).strftime('%H:%M') if guest.checkin_at else ''
    seat = f' · {(event.content or {}).get("seat_label") or "Bàn"} {guest.table_no}' if guest.table_no else ''
    return f'🎟️ <b>Khách VIP đã đến · {_e(event.title)}</b>\n{_e(who)}{_e(seat)}{f" · {at}" if at else ""}'


def _vip_run(guest_id):
    from app.models import InviteGuest

    try:
        row = _settings()
        guest = InviteGuest.objects.select_related('event').filter(pk=guest_id).first()
        if row is not None and guest is not None:
            _broadcast(row, guest.event, _vip_message(guest))
    except Exception:
        logger.exception('invite vip notice failed')
    finally:
        if not RUN_INLINE:
            close_old_connections()
            connection.close()


def notify_vip_checkin(guest):
    """Báo người nhận báo cáo khi khách VIP check-in. Chạy nền; lỗi không ảnh hưởng check-in."""
    if RUN_INLINE:
        _vip_run(guest.pk)
    else:
        threading.Thread(target=_vip_run, args=(guest.pk,), daemon=False, name='invite-vip').start()
