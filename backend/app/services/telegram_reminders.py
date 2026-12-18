"""Nhắc việc qua bot Telegram / Zalo (người dùng chốt 2026-12-18; cài đặt ở mục Gửi việc → «Nhắc việc»).

Chỉ nhắc **người phụ trách** (người có nút trên tin), chỉ việc có lịch hôm nay trên lưới phân công, 5 loại việc
(lọc bằng `kinds`; trống = cả 5). Bảng cài đặt riêng `TelegramReminderSettings`, mặc định tắt cả hai.

1. **Nhắc bắt đầu** (`start_enabled`): tới giờ làm + `start_delay_minutes` (mặc định 30) mà việc vẫn «Chờ thực hiện»
   → một tin có nút ▶️ Bắt đầu. Chỉ ngày ĐẦU của việc (ngày đầu có lịch); việc trễ những ngày sau chỉ nằm trong tin
   cuối ngày. Giờ làm = giờ bắt đầu trên phiếu (StaffTask.start_at) nếu đúng hôm nay và khác 00:00, không thì giờ vào
   ca theo ca trên lưới × Cài đặt OT của ngày (ca Sáng / Cả ngày = đầu khung sáng, ca Chiều = đầu khung chiều).
   Dự án: Công việc lá 0% có người trên lưới hôm nay, hôm nay là ngày đầu có lịch → nút Bắt đầu (25%).
   Chỉ gửi trong `START_WINDOW_HOURS` 4 giờ sau mốc (bật tính năng giữa ngày không dồn tin cũ). Bảo trì cùng công trình
   gom một thẻ như tin hằng ngày. Một lần / việc / ngày (TelegramMessageLog source_type `remind_start`).
   **Báo quản lý** (`escalate_enabled`): sau `escalate_minutes` (60) kể từ tin nhắc mà vẫn chưa bắt đầu → một tin cho
   `escalate_user_ids` liệt kê các việc (source_type `remind_escalate`, một lần / việc / ngày).
2. **Nhắc cuối ngày** (`day_end_enabled`): từ `day_end_time` (17:00) tới hết ngày, mỗi người phụ trách một lần / ngày
   (source_type `remind_day_end`): việc còn mở có lịch hôm nay mà THIẾU một trong ghi chú ngày · ảnh hiện trường ·
   «Đã làm hôm nay» (ngày cuối: «Xác nhận hoàn thành») — người dùng chốt: cập nhật đủ cả ba mỗi ngày khi chưa xong.
   Dự án theo Công việc (nhật ký ngày: ghi chú, ảnh, Đã làm). Tin tóm tắt (thiếu gì từng việc) + thẻ có nút.

Chạy trong `telegram_tick` (mỗi phút, `run_due`). Theo công tắc «Bật bot gửi tin» + kênh gửi được; tin đi qua
`telegram_service._deliver` (Telegram hoặc Zalo theo kênh của người nhận).
"""
from __future__ import annotations

import logging
from datetime import datetime, time as dtime, timedelta

from django.db import connection
from django.utils import timezone

logger = logging.getLogger(__name__)

KINDS = ('incident', 'repair', 'maintenance', 'construction', 'project')
START_WINDOW_HOURS = 4
SRC_START = 'remind_start'
SRC_ESCALATE = 'remind_escalate'
SRC_DAY_END = 'remind_day_end'
HEAD_START = '⏰ Đã tới giờ làm, việc chưa bắt đầu'

_table = {'ok': False}


def table_ready():
    if _table['ok']:
        return True
    try:
        _table['ok'] = 'telegram_reminder_settings' in set(connection.introspection.table_names())
    except Exception:
        return False
    return _table['ok']


def get_settings():
    if not table_ready():
        return None
    from app.models import TelegramReminderSettings
    try:
        row, _ = TelegramReminderSettings.objects.get_or_create(pk=1)
    except Exception:
        logger.warning('telegram reminder settings unavailable', exc_info=True)
        return None
    return row


def _kinds(row):
    chosen = [kind for kind in (row.kinds or []) if kind in KINDS]
    return chosen or list(KINDS)


def settings_payload(row=None):
    row = row or get_settings()
    if row is None:
        return None
    from app.models import User
    from app.services.messaging import channel_of, reachable_q

    candidates = [
        {'id': user.id, 'name': user.full_name or user.username, 'channel': channel_of(user)}
        for user in User.objects.filter(reachable_q(), status='active', is_terminated=False)
        .distinct().order_by('full_name', 'username')[:300]
    ]
    return {
        'start_enabled': bool(row.start_enabled),
        'start_delay_minutes': int(row.start_delay_minutes or 0),
        'escalate_enabled': bool(row.escalate_enabled),
        'escalate_minutes': int(row.escalate_minutes or 0),
        'escalate_user_ids': [int(uid) for uid in (row.escalate_user_ids or []) if str(uid).isdigit()],
        'day_end_enabled': bool(row.day_end_enabled),
        'day_end_time': row.day_end_time.strftime('%H:%M') if hasattr(row.day_end_time, 'strftime') else str(row.day_end_time)[:5],
        'kinds': [kind for kind in (row.kinds or []) if kind in KINDS],
        'candidates': candidates,
    }


def apply_settings(data):
    row = get_settings()
    if row is None:
        raise ValueError('Chưa cập nhật CSDL (migrate) cho phần nhắc việc.')
    for field in ('start_enabled', 'escalate_enabled', 'day_end_enabled'):
        if field in data:
            setattr(row, field, bool(data.get(field)))
    for field, low, high in (('start_delay_minutes', 0, 240), ('escalate_minutes', 10, 480)):
        if field in data and data[field] not in (None, ''):
            value = int(data[field])
            if not low <= value <= high:
                raise ValueError(f'Số phút phải từ {low} đến {high}.')
            setattr(row, field, value)
    if 'day_end_time' in data and data['day_end_time']:
        try:
            row.day_end_time = datetime.strptime(str(data['day_end_time'])[:5], '%H:%M').time()
        except ValueError:
            raise ValueError('Giờ nhắc cuối ngày không hợp lệ (HH:mm).')
    if 'kinds' in data:
        kinds = data.get('kinds') or []
        if not isinstance(kinds, list):
            raise ValueError('Loại việc không hợp lệ.')
        row.kinds = [kind for kind in KINDS if kind in kinds]
    if 'escalate_user_ids' in data:
        from app.models import User
        from app.services.messaging import reachable_q
        ids = data.get('escalate_user_ids') or []
        if not isinstance(ids, list):
            raise ValueError('Người nhận không hợp lệ.')
        wanted = {int(uid) for uid in ids if str(uid).isdigit()}
        valid = set(User.objects.filter(reachable_q(), pk__in=wanted, status='active', is_terminated=False)
                    .values_list('id', flat=True))
        if wanted - valid:
            raise ValueError('Người nhận báo quản lý phải đang làm việc và đã liên kết Telegram hoặc Zalo.')
        row.escalate_user_ids = sorted(valid)
    if row.escalate_enabled and not row.escalate_user_ids:
        raise ValueError('Chọn người nhận khi bật «Báo quản lý».')
    row.save()
    return row


# ---------------------------------------------------------------- dữ liệu chung

def _sent_keys(source_type, day):
    from app.models import TelegramMessageLog
    return set(TelegramMessageLog.objects.filter(
        source_type=source_type, work_date=day, status=TelegramMessageLog.STATUS_SENT,
    ).values_list('user_id', 'source_id'))


def _today_items(day, tg, kinds):
    """{người phụ trách: [item]} — việc có lịch hôm nay, người nhận là người phụ trách (lead / both)."""
    from app.models import User
    from app.services import telegram_service as ts

    slots = [slot for slot in ts._bind_lead_recipients(ts.collect_slots(day, tg)) if slot['kind'] in kinds]
    by_key = {(slot['kind'], slot['source_id']): slot for slot in slots}
    leads = {slot['lead_recipient_id'] for slot in slots if slot.get('lead_recipient_id')}
    users = {user.id: user for user in User.objects.filter(pk__in=leads, status='active', is_terminated=False)}
    out = {}
    for uid, user in users.items():
        items = [item for item in ts.items_for_user(slots, uid, tg, day) if item['role'] in ('lead', 'both')]
        if items:
            out[user] = items
    return out, by_key


def _board_task(user, kind, source_id):
    """StaffTask của người phụ trách (không đồng bộ mỗi phút; thiếu thì đồng bộ một lần)."""
    from app.models import StaffTask
    from app.services.staff_task_service import sync_source, task_subject_ids

    query = StaffTask.objects.filter(source_type=kind, source_id=source_id, assignee_id__in=task_subject_ids(user))
    task = query.order_by('-id').first()
    if task is None:
        try:
            sync_source(kind, source_id)
        except Exception:
            logger.warning('reminder sync failed %s#%s', kind, source_id, exc_info=True)
        task = query.order_by('-id').first()
    return task


def _shift_start(day, shifts):
    """Giờ vào ca theo ca trên lưới × Cài đặt OT của ngày."""
    from app.services import ot_calc, ot_policy
    try:
        windows = ot_calc.business_windows(day, ot_policy.policy_for(day))
    except Exception:
        windows = []
    if not windows:
        windows = [(8 * 60, 11 * 60 + 30), (13 * 60, 17 * 60)]
    codes = {code for code in shifts if code}
    minute = windows[-1][0] if codes == {'pm'} and len(windows) > 1 else windows[0][0]
    return timezone.make_aware(datetime.combine(day, dtime(minute // 60, minute % 60)))


def _project_task(source_id):
    from app.models import ProjectTask
    return ProjectTask.objects.select_related('project').filter(pk=source_id).first()


def _project_first_day(task_id):
    from app.models import ProjectTaskDailyStaffing
    return (ProjectTaskDailyStaffing.objects.filter(task_id=task_id)
            .order_by('work_date').values_list('work_date', flat=True).first())


# ---------------------------------------------------------------- 1. nhắc bắt đầu

def _needs_start(user, item, slot, day):
    """(mốc giờ làm, khóa nhật ký) nếu việc chưa bắt đầu và hôm nay là ngày đầu; None nếu không cần nhắc."""
    from app.models import StaffTask
    from app.services.staff_task_service import work_dates_for_tasks

    shifts = set((slot or {}).get('shifts', {}).values())
    if item['kind'] == 'project':
        task = _project_task(item['source_id'])
        if task is None or int(task.progress_percent or 0) > 0 or task.status == 'completed':
            return None
        if _project_first_day(task.id) != day:
            return None
        return _shift_start(day, shifts), task.id
    task = _board_task(user, item['kind'], item['source_id'])
    if task is None or task.status != StaffTask.STATUS_ASSIGNED:
        return None
    dates = work_dates_for_tasks([task]).get((task.source_type, task.source_id), [])
    if not dates or dates[0] != day.isoformat():
        return None
    start = timezone.localtime(task.start_at) if task.start_at else None
    if start and start.date() == day and (start.hour, start.minute) != (0, 0):
        return start, item['source_id']
    return _shift_start(day, shifts), item['source_id']


def _start_reminders(now, rule, tg):
    from app.models import TelegramMessageLog
    from app.services import telegram_service as ts

    day = timezone.localtime(now).date()
    plan, slots = _today_items(day, tg, _kinds(rule))
    sent = _sent_keys(SRC_START, day)
    delay = timedelta(minutes=int(rule.start_delay_minutes or 0))
    count = 0
    for user, items in plan.items():
        due_items = []
        for item in items:
            if (user.id, item['source_id']) in sent:
                continue
            check = _needs_start(user, item, slots.get((item['kind'], item['source_id'])), day)
            if check is None:
                continue
            start_at, _key = check
            due = start_at + delay
            if due <= now <= due + timedelta(hours=START_WINDOW_HOURS):
                due_items.append({**item, 'start_label': timezone.localtime(start_at).strftime('%H:%M')})
        for card in ts.group_digest_items(due_items):
            members = card.get('group') or [card]
            starts = sorted({m['start_label'] for m in members})
            if 'group' in card:
                body = ts.format_group_card(day, card)
                markup = ts._task_keyboard(user, members, numbered=True)
            else:
                body = ts.format_card(day, card)
                markup = ts._task_keyboard(user, [card], numbered=False)
            text = (f'<b>{HEAD_START}</b>\nGiờ làm: {", ".join(starts)}. Đến nơi thì bấm Bắt đầu để cập nhật '
                    f'Bảng công việc.\n\n{body}')
            ok = ts._deliver(tg, user, text, kind=TelegramMessageLog.KIND_REMINDER, source_type=SRC_START,
                             source_id=members[0]['source_id'], work_date=day, reply_markup=markup, track=False)
            if ok:
                count += 1
                for member in members[1:]:
                    ts._log(user, kind=TelegramMessageLog.KIND_REMINDER, status=TelegramMessageLog.STATUS_SENT,
                            detail='(gom chung tin nhắc bắt đầu)', source_type=SRC_START,
                            source_id=member['source_id'], work_date=day)
    return count


def _escalations(now, rule, tg):
    """Vẫn chưa bắt đầu sau escalate_minutes kể từ tin nhắc → một tin cho người nhận báo quản lý."""
    from app.models import TelegramMessageLog, User
    from app.services import telegram_service as ts

    day = timezone.localtime(now).date()
    cutoff = now - timedelta(minutes=int(rule.escalate_minutes or 60))
    reminded = list(TelegramMessageLog.objects.filter(
        source_type=SRC_START, work_date=day, status=TelegramMessageLog.STATUS_SENT, created_at__lte=cutoff,
    ).values_list('user_id', 'source_id'))
    if not reminded:
        return 0
    done = _sent_keys(SRC_ESCALATE, day)
    plan, slots = _today_items(day, tg, _kinds(rule))
    lead_by_id = {user.id: (user, items) for user, items in plan.items()}
    late = []
    for uid, source_id in reminded:
        if (None, source_id) in done or uid not in lead_by_id:
            continue
        user, items = lead_by_id[uid]
        item = next((it for it in items if it['source_id'] == source_id), None)
        if item is None:
            continue
        if _needs_start(user, item, slots.get((item['kind'], item['source_id'])), day) is None:
            continue
        late.append((user, item))
    if not late:
        return 0
    lines = [f'<b>⚠️ Việc quá giờ vẫn chưa bắt đầu</b> (đã nhắc người phụ trách hơn {rule.escalate_minutes} phút)']
    for index, (user, item) in enumerate(late, 1):
        title = ts._job_title(item['kind'], item.get('site') or '')
        extra = ' · '.join(bit for bit in (item.get('system'), f'Đợt {item["batch"]}' if item.get('batch') else '') if bit)
        lines.append(f'{index}. {ts._h(title)}{" · " + ts._h(extra) if extra else ""} — {ts._h(ts._person_name(user))}')
    text = '\n'.join(lines)
    count = 0
    for target in User.objects.filter(pk__in=rule.escalate_user_ids or [], status='active', is_terminated=False):
        if ts._deliver(tg, target, text, kind=TelegramMessageLog.KIND_REMINDER, source_type=SRC_ESCALATE,
                       source_id=None, work_date=day):
            count += 1
    for _user, item in late:
        ts._log(None, kind=TelegramMessageLog.KIND_REMINDER, status=TelegramMessageLog.STATUS_SENT,
                detail='Đã báo quản lý: việc chưa bắt đầu', source_type=SRC_ESCALATE,
                source_id=item['source_id'], work_date=day)
    return count


# ---------------------------------------------------------------- 2. nhắc cuối ngày

def _missing(user, item, day):
    """Danh sách việc còn thiếu hôm nay của một việc (rỗng = đủ)."""
    from app.models import StaffTask, WorkDailyNote, WorkPhoto
    from app.services.telegram_actions import day_state

    if item['kind'] == 'project':
        task = _project_task(item['source_id'])
        if task is None or task.status == 'completed' or int(task.progress_percent or 0) >= 100:
            return []
        from app.services.project_daily_log import day_entries
        try:
            entries = day_entries(task.project, day, today=day)['entries']
        except Exception:
            logger.warning('reminder project day entries failed', exc_info=True)
            return []
        entry = next((e for e in entries if e['task_id'] == task.id), None)
        if entry is None:
            return []
        gaps = []
        if not (entry.get('body') or '').strip() and not entry.get('lines'):
            gaps.append('chưa ghi chú')
        if not entry.get('photos'):
            gaps.append('chưa có ảnh')
        if not entry.get('done'):
            gaps.append('chưa bấm Đã làm')
        return gaps
    task = _board_task(user, item['kind'], item['source_id'])
    if task is None or task.status not in StaffTask.OPEN_STATUSES:
        return []
    state = day_state(task)
    if state == 'none':
        return []
    gaps = []
    if task.status == StaffTask.STATUS_ASSIGNED:
        gaps.append('chưa bắt đầu')
    note = WorkDailyNote.objects.filter(
        source_type=task.source_type, source_id=task.source_id, work_date=day,
    ).values_list('body', flat=True).first()
    if not (note or '').strip():
        gaps.append('chưa ghi chú')
    if not WorkPhoto.objects.filter(source_type=task.source_type, source_id=task.source_id, work_date=day,
                                    deleted_at__isnull=True).exists():
        gaps.append('chưa có ảnh')
    if state == 'last':
        gaps.append('chưa xác nhận hoàn thành')
    elif state == 'todo':
        gaps.append('chưa bấm Đã làm hôm nay')
    return gaps


def _day_end(now, rule, tg):
    from app.models import TelegramMessageLog
    from app.services import telegram_service as ts

    local = timezone.localtime(now)
    day = local.date()
    if local.time() < rule.day_end_time:
        return 0
    plan, _slots = _today_items(day, tg, _kinds(rule))
    done = {uid for uid, _sid in _sent_keys(SRC_DAY_END, day)}
    count = 0
    for user, items in plan.items():
        if user.id in done:
            continue
        lacking = []
        for item in items:
            gaps = _missing(user, item, day)
            if gaps:
                lacking.append({**item, 'gaps': gaps})
        if not lacking:
            continue
        cards = ts.group_digest_items(lacking)
        lines = [f'<b>🌇 Cuối ngày {day.strftime("%d/%m")} — còn {len(lacking)} việc chưa cập nhật đủ</b>']
        for index, card in enumerate(cards, 1):
            members = card.get('group') or [card]
            title = ts._h(ts._job_title(card['kind'], card.get('site') or ''))
            if len(members) == 1:
                extra = ' · '.join(bit for bit in (members[0].get('system'),
                                                   f'Đợt {members[0]["batch"]}' if members[0].get('batch') else '') if bit)
                lines.append(f'{index}. {title}{" · " + ts._h(extra) if extra else ""} — {", ".join(members[0]["gaps"])}')
            else:
                lines.append(f'{index}. {title}')
                for member in members:
                    name = ' · '.join(bit for bit in (member.get('system'),
                                                      f'Đợt {member["batch"]}' if member.get('batch') else '') if bit)
                    lines.append(f'   • {ts._h(name or "Hệ thống")} — {", ".join(member["gaps"])}')
        lines.append('')
        lines.append('Mỗi ngày khi việc chưa xong: ghi chú, gửi ảnh và bấm «Đã làm hôm nay» (ngày cuối: Hoàn thành). '
                     'Nút ở các tin bên dưới.')
        ok = ts._deliver(tg, user, '\n'.join(lines), kind=TelegramMessageLog.KIND_REMINDER,
                         source_type=SRC_DAY_END, source_id=user.id, work_date=day)
        if not ok:
            continue
        count += 1
        for card in cards:
            if 'group' in card:
                body = ts.format_group_card(day, card)
                markup = ts._task_keyboard(user, card['group'], numbered=True)
            else:
                body = ts.format_card(day, card)
                markup = ts._task_keyboard(user, [card], numbered=False)
            ts._deliver(tg, user, body, kind=TelegramMessageLog.KIND_REMINDER, source_type='remind_card',
                        source_id=card['source_id'], work_date=day, reply_markup=markup, track=False)
    return count


# ---------------------------------------------------------------- vòng chạy

def run_due(now=None):
    """Gọi mỗi phút trong telegram_tick. Lỗi một phần không chặn phần kia."""
    rule = get_settings()
    if rule is None or not (rule.start_enabled or rule.day_end_enabled):
        return {'start': 0, 'escalate': 0, 'day_end': 0}
    from app.services import telegram_service as ts

    tg = ts.get_settings()
    if not tg.is_active or not ts._any_channel(tg):
        return {'start': 0, 'escalate': 0, 'day_end': 0}
    now = now or timezone.now()
    result = {'start': 0, 'escalate': 0, 'day_end': 0}
    if rule.start_enabled:
        try:
            result['start'] = _start_reminders(now, rule, tg)
        except Exception:
            logger.exception('telegram start reminders failed')
        if rule.escalate_enabled:
            try:
                result['escalate'] = _escalations(now, rule, tg)
            except Exception:
                logger.exception('telegram reminder escalation failed')
    if rule.day_end_enabled:
        try:
            result['day_end'] = _day_end(now, rule, tg)
        except Exception:
            logger.exception('telegram day-end reminders failed')
    return result
