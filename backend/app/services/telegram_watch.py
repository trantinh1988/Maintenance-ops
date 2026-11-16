"""Người nhận giám sát: nhận tin mọi công việc (tạo mới, cập nhật, hoàn thành) của 5 loại việc.

Luồng:
  1. Signal (signals_telegram_watch.py) và hook lưới phân công chỉ ghi một dòng TelegramWatchEvent,
     trong cùng transaction với thao tác gốc (rollback thì mất theo) và trong savepoint riêng,
     nên lỗi ghi sự kiện không làm hỏng việc lưu phiếu.
  2. dispatch_due() (gọi trong telegram_poll và telegram_tick) gom sự kiện theo phiếu: nhóm có sự kiện
     đầu tiên đã qua WINDOW_SECONDS mới gửi, nên sửa một phiếu nhiều lần chỉ ra một tin.
  3. Chỉ gửi cho người giám sát chọn đúng loại việc + loại sự kiện, còn hoạt động, đã liên kết Telegram,
     và có quyền Xem module đó (theo tài khoản đăng nhập đã liên kết hồ sơ). Không gửi cho chính người thao tác.

Hai bảng mới đọc qua _tables_ready(): worker chạy code mới trước khi migrate vẫn không lỗi.
"""
from __future__ import annotations

import logging
import time
from datetime import timedelta

from django.core.cache import cache
from django.db import connection, transaction
from django.utils import timezone

logger = logging.getLogger(__name__)

WINDOW_SECONDS = 60
KEEP_DAYS = 7
LOCK_KEY = 'tg:watch:dispatch'

KINDS = ('incident', 'repair', 'maintenance', 'construction', 'project')
EVENTS = ('created', 'updated', 'completed')
EVENT_LABEL = {'created': 'Tạo mới', 'updated': 'Cập nhật', 'completed': 'Hoàn thành'}
EVENT_ICON = {'created': '🆕', 'updated': '✏️', 'completed': '✅'}
# Loại sự kiện trong hàng đợi → loại việc người giám sát chọn.
SOURCE_KIND = {
    'incident': 'incident',
    'repair': 'repair',
    'maintenance': 'maintenance',
    'construction': 'construction',
    'project': 'project',
    'project_task': 'project',
}
KIND_MODULE = {
    'incident': 'incidents',
    'repair': 'repairs',
    'maintenance': 'assignments_maintenance',
    'construction': 'assignments_construction',
    'project': 'projects',
}

_tables_checked = {'at': 0.0, 'ok': False}


def _tables_ready():
    now = time.monotonic()
    if _tables_checked['ok'] or now - _tables_checked['at'] < 60:
        return _tables_checked['ok']
    _tables_checked['at'] = now
    try:
        names = set(connection.introspection.table_names())
    except Exception:
        return False
    _tables_checked['ok'] = {'telegram_watchers', 'telegram_watch_events'} <= names
    return _tables_checked['ok']


# ---------------------------------------------------------------- ghi sự kiện

def _actor():
    from app.middleware.current_user import get_current_user

    user = get_current_user()
    return user if getattr(user, 'pk', None) else None


def record(source_type, source_id, event, *, label='', changes=None, actor=None):
    """Ghi một sự kiện. Không bao giờ raise ra thao tác gốc."""
    if not source_id or event not in EVENTS or not _tables_ready():
        return
    actor = actor or _actor()
    try:
        from app.models import TelegramWatchEvent

        with transaction.atomic():
            TelegramWatchEvent.objects.create(
                source_type=source_type,
                source_id=int(source_id),
                event=event,
                label=(label or '')[:255],
                changes=list(changes or [])[:20],
                actor=actor,
                actor_name=((getattr(actor, 'full_name', '') or getattr(actor, 'username', '')) if actor else '')[:255],
            )
    except Exception:
        logger.warning('telegram watch record failed %s#%s', source_type, source_id, exc_info=True)


def _names(user_ids):
    from app.models import User

    return {
        user.id: (user.full_name or user.username)
        for user in User.objects.filter(pk__in=list(user_ids))
    }


def record_staffing(kind, source_id, before, after, actor_id=None, reason=''):
    """Thêm / rút người trên lưới phân công (gọi sau commit, từ queue_staffing_delta)."""
    before = before or {}
    after = after or {}
    added = sorted(set(after) - set(before))
    removed = sorted(set(before) - set(after))
    shifted = sorted(uid for uid in set(before) & set(after) if before[uid] != after[uid])
    if not (added or removed or shifted):
        return
    names = _names(set(added) | set(removed) | set(shifted))
    changes = []
    if added:
        changes.append(['Thêm vào lưới', '', ', '.join(names.get(uid, f'#{uid}') for uid in added)])
    if removed:
        changes.append(['Rút khỏi lưới', '', ', '.join(names.get(uid, f'#{uid}') for uid in removed)])
    if reason and (removed or shifted):
        changes.append(['Nguyên nhân', '', reason])
    if shifted:
        changes.append(['Đổi ngày / ca', '', ', '.join(names.get(uid, f'#{uid}') for uid in shifted)])
    from app.models import User

    actor = User.objects.filter(pk=actor_id).first() if actor_id else None
    source_type = 'project_task' if kind == 'project' else kind
    record(source_type, source_id, 'updated', label=source_label(source_type, source_id), changes=changes, actor=actor)


# ---------------------------------------------------------------- nhãn / đường dẫn

def source_label(source_type, source_id):
    from app.models import ConstructionWork, Incident, PersonnelTask, Project, ProjectTask, Repair

    try:
        if source_type == 'incident':
            obj = Incident.objects.select_related('building').filter(pk=source_id).first()
            if obj:
                site = getattr(obj.building, 'name', '') or ''
                return ' — '.join(bit for bit in (site, obj.title or '') if bit) or f'Sự cố #{obj.id}'
        if source_type == 'repair':
            obj = Repair.objects.filter(pk=source_id).first()
            if obj:
                return ' — '.join(bit for bit in (obj.building_name or '', obj.equipment_name or '') if bit) or f'Sửa chữa #{obj.id}'
        if source_type == 'construction':
            obj = ConstructionWork.objects.filter(pk=source_id).first()
            if obj:
                return ' — '.join(bit for bit in (obj.building_name or '', obj.name or '') if bit) or f'Hạng mục #{obj.id}'
        if source_type == 'maintenance':
            obj = PersonnelTask.objects.select_related('building', 'system_type').filter(pk=source_id).first()
            if obj:
                bits = [getattr(obj.building, 'name', '') or '', getattr(obj.system_type, 'name', '') or '']
                if obj.so_thu_tu_dot:
                    bits.append(f'Đợt {obj.so_thu_tu_dot}')
                return ' — '.join(bit for bit in bits if bit) or f'Bảo trì #{obj.id}'
        if source_type == 'project_task':
            obj = ProjectTask.objects.select_related('project').filter(pk=source_id).first()
            if obj:
                return f'{obj.project.name or obj.project.code} — {obj.name}'
        if source_type == 'project':
            obj = Project.objects.filter(pk=source_id).first()
            if obj:
                return ' · '.join(bit for bit in (obj.code or '', obj.name or '') if bit)
    except Exception:
        logger.warning('telegram watch label failed %s#%s', source_type, source_id, exc_info=True)
    return f'#{source_id}'


def _path(source_type, source_id):
    from app.models import ProjectTask
    from app.services.telegram_service import _lead_path

    if source_type == 'project_task':
        project_id = ProjectTask.objects.filter(pk=source_id).values_list('project_id', flat=True).first()
        return _lead_path('project', source_id, project_id) if project_id else ''
    if source_type == 'project':
        return f'/projects/{source_id}'
    return _lead_path(source_type, source_id)


# ---------------------------------------------------------------- quyền

def _permission_subjects(user):
    """Tài khoản dùng để xét quyền: chính người đó, hoặc tài khoản đăng nhập trỏ tới hồ sơ nhân viên này."""
    from app.models import User

    subjects = [user]
    subjects.extend(User.objects.filter(staff_profile_id=user.id, status='active', is_terminated=False))
    if getattr(user, 'staff_profile_id', None):
        profile = User.objects.filter(pk=user.staff_profile_id).first()
        if profile is not None:
            subjects.append(profile)
    return subjects


def allowed_kinds(user):
    """Loại việc người này được nhận: có quyền Xem module và xem được toàn bộ (không phải vai trò giới hạn)."""
    from app.permissions import is_scoped_role, user_has_module_action

    allowed = set()
    for subject in _permission_subjects(user):
        if getattr(subject, 'is_terminated', False) or (subject.status or '') != 'active':
            continue
        if is_scoped_role(subject):
            continue
        for kind, module in KIND_MODULE.items():
            if user_has_module_action(subject, module, 'view'):
                allowed.add(kind)
    return [kind for kind in KINDS if kind in allowed]


# ---------------------------------------------------------------- cấu hình người giám sát

def watcher_payload(*, can_edit=True):
    from app.models import TelegramWatcher, User

    if not _tables_ready():
        return {'ready': False, 'watchers': [], 'candidates': []}
    watchers = [
        {
            'user_id': row.user_id,
            'name': row.user.full_name or row.user.username,
            'username': (row.user.telegram_username or '') if can_edit else '',
            'linked': bool(row.user.telegram_chat_id),
            'kinds': [kind for kind in row.kinds or [] if kind in KINDS],
            'events': [event for event in row.events or [] if event in EVENTS],
            'is_active': row.is_active,
            'allowed_kinds': allowed_kinds(row.user),
        }
        for row in TelegramWatcher.objects.select_related('user').order_by('user__full_name')
    ]
    candidates = []
    if can_edit:
        for user in User.objects.filter(
            status='active', is_terminated=False, telegram_chat_id__isnull=False,
        ).order_by('full_name', 'username'):
            kinds = allowed_kinds(user)
            if kinds:
                candidates.append({
                    'id': user.id,
                    'name': user.full_name or user.username,
                    'username': user.telegram_username or '',
                    'allowed_kinds': kinds,
                })
    return {'ready': True, 'watchers': watchers, 'candidates': candidates}


def save_watchers(rows):
    """Thay toàn bộ danh sách. Từ chối người chưa liên kết / không có quyền với loại việc đã chọn."""
    from app.models import TelegramWatcher, User

    if not _tables_ready():
        raise ValueError('CSDL chưa cập nhật (migration 0183) — chưa lưu được người giám sát')
    if not isinstance(rows, list):
        raise ValueError('Danh sách người giám sát không hợp lệ')
    cleaned = {}
    for item in rows:
        if not isinstance(item, dict):
            raise ValueError('Danh sách người giám sát không hợp lệ')
        try:
            user_id = int(item.get('user_id'))
        except (TypeError, ValueError):
            raise ValueError('Chọn người giám sát')
        user = User.objects.filter(
            pk=user_id, status='active', is_terminated=False, telegram_chat_id__isnull=False,
        ).first()
        if user is None:
            raise ValueError('Người giám sát phải đang làm việc và đã liên kết Telegram')
        kinds = [kind for kind in KINDS if kind in (item.get('kinds') or [])]
        events = [event for event in EVENTS if event in (item.get('events') or [])]
        if not kinds or not events:
            raise ValueError(f'{user.full_name or user.username}: chọn ít nhất một loại việc và một loại tin')
        denied = [kind for kind in kinds if kind not in allowed_kinds(user)]
        if denied:
            from app.services.telegram_service import KIND_LABEL
            names = ', '.join(KIND_LABEL[kind] for kind in denied)
            raise ValueError(f'{user.full_name or user.username} không có quyền Xem toàn bộ: {names}')
        cleaned[user.id] = (kinds, events, bool(item.get('is_active', True)))
    with transaction.atomic():
        TelegramWatcher.objects.exclude(user_id__in=cleaned).delete()
        for user_id, (kinds, events, active) in cleaned.items():
            TelegramWatcher.objects.update_or_create(
                user_id=user_id, defaults={'kinds': kinds, 'events': events, 'is_active': active},
            )
    return watcher_payload()


# ---------------------------------------------------------------- gửi tin

STATUS_FIELD = 'Trạng thái'


def _format(source_type, source_id, events, row):
    from app.services.telegram_service import KIND_ICON, KIND_LABEL, _abs, _h, _open_link
    from app.signals_telegram_watch import status_label

    kind = SOURCE_KIND[source_type]
    label = next((event.label for event in reversed(events) if event.label), '') or source_label(source_type, source_id)
    title = 'Dự án' if source_type == 'project' else KIND_LABEL.get(kind, 'Công việc')
    lines = [f'👁️ Giám sát · {KIND_ICON.get(kind, "📌")} <b>{_h(title)}</b>', f'<b>{_h(label)}</b>']
    actors = {event.actor_name or 'Hệ thống' for event in events}
    single = len(actors) == 1
    if single and events:
        first = timezone.localtime(events[0].created_at)
        last = timezone.localtime(events[-1].created_at)
        span = first.strftime('%H:%M')
        if last.strftime('%H:%M') != span:
            span = f'{span}–{last.strftime("%H:%M")}'
        lines.append(f'👤 {_h(next(iter(actors)))} · {span} {last.strftime("%d/%m")}')
    # Mỗi mục: [nội dung, người]; đổi liên tiếp cùng trường của cùng người gộp thành chuỗi A → B → C.
    entries = []
    for event in events:
        who = event.actor_name or 'Hệ thống'
        if event.event == 'created':
            entries.append({'text': '🆕 Tạo mới', 'who': who})
        for change in event.changes or []:
            field, old, new = (list(change) + ['', '', ''])[:3]
            if field == STATUS_FIELD:
                old, new = status_label(old, source_type) if old else old, status_label(new, source_type) if new else new
            last = entries[-1] if entries else None
            if last and last.get('field') == field and last['who'] == who and old and last['chain'][-1] == old and new:
                last['chain'].append(new)
                continue
            entries.append({'field': field, 'chain': [v for v in (old, new) if v] or [''], 'who': who})
        if event.event == 'completed':
            entries.append({'text': '✅ Hoàn thành', 'who': who})
    for entry in entries:
        text = entry.get('text') or f'✏️ {_h(entry["field"])}: {" → ".join(_h(v) for v in entry["chain"])}'
        lines.append(f'• {text}' if single else f'• {text} · {_h(entry["who"])}')
    link = _open_link(_abs(row, _path(source_type, source_id)))
    if link:
        lines.append(link)
    return '\n'.join(lines)


def _recipients(kind, event_types, actor_ids):
    from app.models import TelegramWatcher
    from app.services.staff_task_service import task_subject_ids

    result = []
    for watcher in TelegramWatcher.objects.select_related('user').filter(is_active=True):
        user = watcher.user
        if not user.telegram_chat_id or user.is_terminated or (user.status or '') != 'active':
            continue
        if kind not in (watcher.kinds or []) or not set(event_types) & set(watcher.events or []):
            continue
        # Người tự thao tác hết các thay đổi trong nhóm thì không cần báo lại.
        if actor_ids and actor_ids <= task_subject_ids(user):
            continue
        if kind not in allowed_kinds(user):
            continue
        result.append(user)
    return result


def dispatch_due(now=None):
    """Gửi các nhóm sự kiện đã đủ thời gian gom. Trả số tin đã gửi."""
    if not _tables_ready():
        return {'sent': 0, 'reason': 'not_migrated'}
    try:
        if not cache.add(LOCK_KEY, 1, 55):
            return {'sent': 0, 'reason': 'locked'}
    except Exception:
        pass
    try:
        return _dispatch(now or timezone.now())
    finally:
        try:
            cache.delete(LOCK_KEY)
        except Exception:
            pass


def _dispatch(now):
    from app.models import TelegramMessageLog, TelegramWatchEvent
    from app.services.telegram_service import _deliver, bot_token, get_settings

    pending = list(TelegramWatchEvent.objects.filter(dispatched_at__isnull=True).order_by('created_at', 'id')[:500])
    if not pending:
        return {'sent': 0}
    row = get_settings()
    active = row.is_active and bool(bot_token(row))
    cutoff = now - timedelta(seconds=WINDOW_SECONDS)
    groups = {}
    for event in pending:
        groups.setdefault((event.source_type, event.source_id), []).append(event)
    sent = 0
    done_ids = []
    for (source_type, source_id), events in groups.items():
        if events[0].created_at > cutoff:
            continue
        done_ids.extend(event.id for event in events)
        kind = SOURCE_KIND.get(source_type)
        if not active or kind is None:
            continue
        event_types = {event.event for event in events}
        actor_ids = {event.actor_id for event in events if event.actor_id}
        if any(event.actor_id is None for event in events):
            actor_ids = set()
        recipients = _recipients(kind, event_types, actor_ids)
        if not recipients:
            continue
        try:
            text = _format(source_type, source_id, events, row)
        except Exception:
            logger.exception('telegram watch format failed %s#%s', source_type, source_id)
            continue
        log_source = 'project' if source_type == 'project_task' else source_type
        for user in recipients:
            if _deliver(row, user, text, kind=TelegramMessageLog.KIND_WATCH, source_type=log_source, source_id=source_id):
                sent += 1
    if done_ids:
        TelegramWatchEvent.objects.filter(pk__in=done_ids).update(dispatched_at=now)
    TelegramWatchEvent.objects.filter(dispatched_at__lt=now - timedelta(days=KEEP_DAYS)).delete()
    return {'sent': sent}


def send_test(user):
    from app.models import TelegramMessageLog
    from app.services.telegram_service import _deliver, bot_token, get_settings

    row = get_settings()
    if not bot_token(row):
        raise RuntimeError('Chưa có token bot')
    if not user.telegram_chat_id:
        raise RuntimeError('Người này chưa liên kết Telegram')
    text = '👁️ Giám sát · Tin thử\nBạn sẽ nhận tin tạo mới / cập nhật / hoàn thành công việc theo lựa chọn ở Hệ thống → Telegram.'
    if not _deliver(row, user, text, kind=TelegramMessageLog.KIND_WATCH):
        raise RuntimeError('Không gửi được tin thử')
    return {'detail': 'Đã gửi tin thử'}
