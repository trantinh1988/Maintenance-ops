"""
Task nhân viên — đồng bộ từ phiếu nguồn, trạng thái, bàn giao, ảnh theo ngày.

Phiếu gốc vẫn là nguồn sự thật về việc. StaffTask chỉ giao cho Người phụ trách.
Ảnh WorkPhoto gắn phiếu + ngày, nên bàn giao không làm mất nhật ký.
"""
from __future__ import annotations

import hashlib
import io
import logging
import re
import uuid
from datetime import date, datetime, timedelta

from django.core.files.base import ContentFile
from django.db import IntegrityError, transaction
from django.db.models import Q
from django.utils import timezone
from PIL import Image, ImageOps, UnidentifiedImageError

from app.constants import UserRole
from app.models import (
    ConstructionWork,
    ConstructionWorkDailyStaffing,
    Incident,
    PersonnelTask,
    PersonnelTaskDailyStaffing,
    Project,
    ProjectItem,
    ProjectTaskDailyStaffing,
    Repair,
    RepairDailyStaffing,
    StaffTask,
    User,
    WorkDailyNote,
    WorkPhoto,
)
from app.permissions import user_has_module_action

logger = logging.getLogger(__name__)

OPEN = StaffTask.OPEN_STATUSES
MAX_PHOTO_BYTES = 8 * 1024 * 1024
MAX_PHOTOS_PER_USER_DAY = 12
MAX_EDGE = 2048
THUMB_EDGE = 320
SUMMARY_LIMIT = 400

SOURCE_LABELS = {
    StaffTask.SOURCE_CONSTRUCTION: 'Hạng mục nhỏ',
    StaffTask.SOURCE_MAINTENANCE: 'Bảo trì',
    StaffTask.SOURCE_INCIDENT: 'Sự cố',
    StaffTask.SOURCE_REPAIR: 'Sửa chữa',
    StaffTask.SOURCE_PROJECT: 'Dự án',
}

SOURCE_PATHS = {
    StaffTask.SOURCE_CONSTRUCTION: '/assignments/construction?id={id}',
    StaffTask.SOURCE_MAINTENANCE: '/assignments/add?id={id}',
    StaffTask.SOURCE_INCIDENT: '/incidents?id={id}',
    StaffTask.SOURCE_REPAIR: '/repairs?id={id}',
    StaffTask.SOURCE_PROJECT: '/projects/{id}',
}

# Cùng tập nhân viên với ô phân công Bảo trì / Sự cố / Hạng mục nhỏ.
TECH_DEPARTMENTS = {'kỹ thuật', 'đội ngoài'}

CLOSED_CONSTRUCTION = {'completed', 'cancelled'}
CLOSED_REPAIR = {'completed', 'returned', 'cancelled'}
CLOSED_INCIDENT = {'resolved', 'closed'}
CLOSED_MAINTENANCE = {'completed', 'done', 'cancelled', 'inactive'}
PROJECT_OPEN = {'planning', 'in_progress', 'pending_acceptance'}
PROJECT_DONE = {'accepted', 'closed'}
PROJECT_WORKFLOW_STATUSES = ('planning', 'in_progress', 'pending_acceptance')
PROJECT_STATUS_LABELS = {
    'planning': 'Lập kế hoạch',
    'in_progress': 'Đang thực hiện',
    'pending_acceptance': 'Chờ nghiệm thu',
    'accepted': 'Đã nghiệm thu',
    'closed': 'Đã đóng',
    'cancelled': 'Đã hủy',
}

# Ảnh OT chỉ đi qua phiên ngoài giờ (in dấu giờ máy chủ), không nhận qua tải ảnh thường.
PHASES = {choice[0] for choice in WorkPhoto.PHASE_CHOICES} - WorkPhoto.OT_PHASES


class StaffTaskError(Exception):
    def __init__(self, message):
        super().__init__(message)
        self.message = message


def source_path(source_type, source_id):
    template = SOURCE_PATHS.get(source_type)
    if not template or not source_id:
        return ''
    return template.format(id=source_id)


def user_can_edit_tasks(user):
    return user_has_module_action(user, 'tasks', 'edit')


def user_oversees_tasks(user):
    """Xem việc của mọi người: quyền «Xem tất cả» (tasks.view_all) trên tab Vai trò.

    Không có quyền đó thì chỉ thấy việc mình phụ trách hoặc thực hiện. Kỹ thuật viên /
    QL dự án (SCOPED_ROLES) luôn chỉ thấy việc của mình.
    """
    from app.permissions import is_scoped_role
    return (
        not is_scoped_role(user)
        and user_has_module_action(user, 'tasks', 'view')
        and user_has_module_action(user, 'tasks', 'view_all')
    )


def user_can_delete_photos(user):
    """Xóa ảnh hiện trường: ô «Xóa ảnh» (tasks.delete) trên ma trận vai trò."""
    return user_has_module_action(user, 'tasks', 'delete')


def user_manages_tasks(user):
    """Cập nhật việc của người khác: xem được mọi việc và có quyền Sửa trên Bảng công việc."""
    return user_oversees_tasks(user) and user_can_edit_tasks(user)


def linked_staff_user_id(user):
    """Hồ sơ nhân viên của người dùng: User.staff_profile của tài khoản đăng nhập, hoặc chính hồ sơ."""
    if user is None:
        return None
    if getattr(user, 'staff_profile_id', None):
        return user.staff_profile_id
    if getattr(user, 'role', None) == UserRole.TECHNICIAN and (getattr(user, 'employee_code', None) or '').strip():
        return user.id
    return None


def maintenance_tasks_for_user(queryset, user):
    """Kỹ thuật viên thấy bảo trì mình phụ trách hoặc được phân công."""
    if getattr(user, 'role', None) != UserRole.TECHNICIAN:
        return queryset
    from app.services.technician_work_access import filter_maintenance_queryset_for_user
    return filter_maintenance_queryset_for_user(queryset, user)


def task_subject_ids(user):
    """Tài khoản đăng nhập và hồ sơ nhân viên đã liên kết được tính là một người (= people.same_person_ids)."""
    from app.services.people import same_person_ids
    return same_person_ids(user)


def _clip(value, limit):
    text = (value or '').strip()
    if len(text) <= limit:
        return text
    return text[: limit - 1].rstrip() + '…'


def _leader_slot(source_type, source_id, leader_id, *, title, site_name, summary, start_at, due_at):
    if not leader_id:
        return None
    return {
        'source_type': source_type,
        'source_id': source_id,
        'user_id': leader_id,
        'role': StaffTask.ROLE_LEAD,
        'title': _clip(title, 255),
        'site_name': _clip(site_name, 255),
        'summary': _clip(summary, SUMMARY_LIMIT),
        'start_at': start_at,
        'due_at': due_at,
    }


def _construction_slots(works):
    slots = []
    for work in works:
        if (work.status or '') in CLOSED_CONSTRUCTION:
            continue
        slot = _leader_slot(
            StaffTask.SOURCE_CONSTRUCTION,
            work.id,
            work.leader_id,
            title=work.name,
            site_name=work.building_name,
            summary=work.description,
            start_at=work.start_date,
            due_at=work.end_date,
        )
        if slot:
            slots.append(slot)
    return slots


def _maintenance_slots(tasks):
    slots = []
    for task in tasks:
        if task.work_type != 'maintenance' or task.from_execution_plan:
            continue
        if (task.status or '') in CLOSED_MAINTENANCE:
            continue
        building = getattr(task, 'building', None)
        system = getattr(task, 'system_type', None)
        title = 'Bảo trì'
        if system and getattr(system, 'name', None):
            title = f'Bảo trì · {system.name}'
        if task.so_thu_tu_dot:
            title = f'{title} · Đợt {task.so_thu_tu_dot}'
        slot = _leader_slot(
            StaffTask.SOURCE_MAINTENANCE,
            task.id,
            task.leader_id,
            title=title,
            site_name=getattr(building, 'name', '') or '',
            summary=task.description,
            start_at=task.execution_date,
            due_at=task.end_date,
        )
        if slot:
            slots.append(slot)
    return slots


def _incident_slots(incidents):
    slots = []
    for incident in incidents:
        if (incident.status or '') in CLOSED_INCIDENT:
            continue
        building = getattr(incident, 'building', None)
        slot = _leader_slot(
            StaffTask.SOURCE_INCIDENT,
            incident.id,
            incident.leader_id,
            title=incident.title,
            site_name=getattr(building, 'name', '') or '',
            summary=incident.description or incident.error_description,
            start_at=incident.execution_start or incident.reported_at,
            due_at=incident.execution_end,
        )
        if slot:
            slots.append(slot)
    return slots


def _repair_slots(repairs):
    from app.services.repair_code import codes_for

    repairs = [r for r in repairs if (r.status or '') not in CLOSED_REPAIR]
    codes = codes_for(repairs)
    slots = []
    for repair in repairs:
        title = repair.equipment_name or ''
        equipment = getattr(repair, 'equipment', None)
        if not title and equipment is not None:
            title = getattr(equipment, 'name', '') or ''
        code = codes.get(repair.id) or ''
        # Mã phiếu đứng đầu tiêu đề (services/repair_code.py) — tìm / nhận ra việc theo mã.
        if code:
            title = f'{code} · {title}' if title else code
        if not title:
            title = f'Sửa chữa #{repair.id}'
        slot = _leader_slot(
            StaffTask.SOURCE_REPAIR,
            repair.id,
            repair.leader_id,
            title=title,
            site_name=repair.building_name or '',
            summary=repair.description,
            start_at=repair.receive_date,
            due_at=repair.expected_return_date,
        )
        if slot:
            slots.append(slot)
    return slots


def _project_staff_status(project_status):
    if project_status == 'planning':
        return StaffTask.STATUS_ASSIGNED
    if project_status in ('in_progress', 'pending_acceptance'):
        return StaffTask.STATUS_IN_PROGRESS
    if project_status in PROJECT_DONE:
        return StaffTask.STATUS_DONE
    return StaffTask.STATUS_CANCELLED


def _on_date(value):
    day = _as_local_date(value)
    if day is None:
        return None
    return timezone.make_aware(datetime.combine(day, datetime.min.time()))


def _project_slots(projects):
    slots = []
    for project in projects:
        if (project.status or '') not in PROJECT_OPEN:
            continue
        building = getattr(project, 'building', None)
        site = getattr(building, 'name', '') or (project.building_name or '')
        title = (project.name or '').strip() or (project.code or '').strip() or f'Dự án #{project.id}'
        if project.code and project.name:
            title = f'{project.code} · {project.name}'
        slot = _leader_slot(
            StaffTask.SOURCE_PROJECT,
            project.id,
            project.project_manager_id,
            title=title,
            site_name=site,
            summary=project.description,
            start_at=_on_date(project.start_date),
            due_at=_on_date(project.planned_end_date or project.actual_end_date),
        )
        if slot:
            slots.append(slot)
    return slots


_SYSTEM_HINT = re.compile(
    r'(camera|cổng|cửa|âm\s*thanh|pccc|báo\s*(cháy|động)|chống|access|cslt|sét|thang\s*máng|cđn)',
    re.IGNORECASE,
)
_LEADING_SYSTEM = re.compile(r'^(?:ht|hệ\s*thống)\s+', re.IGNORECASE)
_LEADING_VERB = re.compile(r'^(?:lắp\s*đặt|thi\s*công)\s+', re.IGNORECASE)


def _system_token(value):
    text = (value or '').strip().strip('()')
    previous = None
    while text and text != previous:
        previous = text
        text = _LEADING_VERB.sub('', text).strip()
        text = _LEADING_SYSTEM.sub('', text).strip(' -–—')
    return text.strip(' -–—')


def _split_system_list(value):
    names = []
    seen = set()
    for part in re.split(r'\s*(?:,|;|\+)\s*', value or ''):
        token = _system_token(part)
        key = token.casefold()
        if not token or key in seen:
            continue
        seen.add(key)
        names.append(token)
    return names


def _project_system_names(scope, item_names):
    from_items = []
    for name in item_names:
        if not _SYSTEM_HINT.search(name or ''):
            continue
        token = _system_token(name)
        if token:
            from_items.append(token)
    if from_items:
        return _split_system_list(', '.join(from_items))
    text = (scope or '').strip()
    included = re.search(r'gồm\s*\(?\s*(.+)$', text, flags=re.IGNORECASE)
    if included:
        text = included.group(1)
    else:
        headed = re.search(r'hệ\s*thống\s+(.+)$', text, flags=re.IGNORECASE)
        if headed:
            text = headed.group(1)
    names = []
    seen = set()
    for part in re.split(r'\s*(?:,|;|\+|-)\s*', text):
        raw = (part or '').strip()
        marked = bool(re.match(r'^(?:ht|hệ\s*thống)\b', _LEADING_VERB.sub('', raw).strip(), flags=re.IGNORECASE))
        token = _system_token(raw)
        if not token or len(token) > 40:
            continue
        if not marked and not _SYSTEM_HINT.search(token):
            continue
        key = token.casefold()
        if key in seen:
            continue
        seen.add(key)
        names.append(token)
    return names


def system_names_for_tasks(tasks):
    """Tên hệ thống để hiện dưới công trình. Bảo trì không trả tên từng hệ."""
    grouped = {}
    for task in tasks:
        grouped.setdefault(task.source_type, set()).add(task.source_id)
    labels = {}

    construction_ids = grouped.get(StaffTask.SOURCE_CONSTRUCTION) or set()
    if construction_ids:
        for row_id, system in ConstructionWork.objects.filter(pk__in=construction_ids).values_list('id', 'system'):
            names = _split_system_list(system or '')
            if names:
                labels[(StaffTask.SOURCE_CONSTRUCTION, row_id)] = ', '.join(names)

    incident_ids = grouped.get(StaffTask.SOURCE_INCIDENT) or set()
    if incident_ids:
        rows = Incident.objects.filter(pk__in=incident_ids).select_related('system_type')
        for incident in rows:
            name = getattr(getattr(incident, 'system_type', None), 'name', '') or ''
            if name.strip():
                labels[(StaffTask.SOURCE_INCIDENT, incident.id)] = name.strip()

    repair_ids = grouped.get(StaffTask.SOURCE_REPAIR) or set()
    if repair_ids:
        for row_id, system in Repair.objects.filter(pk__in=repair_ids).values_list('id', 'system_type_name'):
            if (system or '').strip():
                labels[(StaffTask.SOURCE_REPAIR, row_id)] = system.strip()

    project_ids = grouped.get(StaffTask.SOURCE_PROJECT) or set()
    if project_ids:
        items = {}
        for project_id, name in ProjectItem.objects.filter(phase__project_id__in=project_ids).values_list('phase__project_id', 'name'):
            items.setdefault(project_id, []).append(name)
        for project in Project.objects.filter(pk__in=project_ids).only('id', 'work_scope'):
            names = _project_system_names(project.work_scope, items.get(project.id, []))
            if names:
                labels[(StaffTask.SOURCE_PROJECT, project.id)] = ', '.join(names)
    return labels


def project_task_names_for_tasks(tasks, viewer_ids=None, today=None):
    """Tên Công việc dự án hiện dưới công trình trên thẻ việc Dự án (thay tên hệ thống — cùng Lịch công tác).

    Công việc có người trên lưới vào ngày gần hôm nay nhất: hôm nay → ngày sắp tới gần nhất → ngày đã qua
    gần nhất. Việc xem với vai trò người thực hiện chỉ lấy Công việc có tên người đó (`viewer_ids`).
    Trả {(project, project_id, viewer_role): [tên, …]}.
    """
    project_ids = {task.source_id for task in tasks if task.source_type == StaffTask.SOURCE_PROJECT}
    if not project_ids:
        return {}
    today = today or timezone.localdate()
    viewer_ids = set(viewer_ids or ())
    rows = {}
    for project_id, task_id, name, user_id, work_date in ProjectTaskDailyStaffing.objects.filter(
        task__project_id__in=project_ids,
    ).values_list('task__project_id', 'task_id', 'task__name', 'user_id', 'work_date'):
        rows.setdefault(project_id, []).append((task_id, (name or '').strip(), user_id, work_date))

    def pick(items):
        if not items:
            return []
        days = {item[3] for item in items}
        future = [day for day in days if day >= today]
        target = min(future) if future else max(days)
        names = []
        seen = set()
        for task_id, name, _user, work_date in sorted(items, key=lambda item: item[0]):
            if work_date != target or not name or task_id in seen:
                continue
            seen.add(task_id)
            names.append(name)
        return names

    out = {}
    for project_id, items in rows.items():
        out[(StaffTask.SOURCE_PROJECT, project_id, 'lead')] = pick(items)
        if viewer_ids:
            out[(StaffTask.SOURCE_PROJECT, project_id, 'executor')] = pick(
                [item for item in items if item[2] in viewer_ids]
            )
    return out


def _latest_status_map(slots):
    """Trạng thái mới nhất của từng người trên từng phiếu."""
    keys = {(slot['source_type'], slot['source_id'], slot['user_id']) for slot in slots}
    if not keys:
        return {}
    latest = {}
    rows = StaffTask.objects.filter(
        source_type__in={key[0] for key in keys},
        source_id__in={key[1] for key in keys},
        assignee_id__in={key[2] for key in keys},
    ).order_by('id').values_list('source_type', 'source_id', 'assignee_id', 'status')
    for source_type, source_id, assignee_id, row_status in rows:
        key = (source_type, source_id, assignee_id)
        if key in keys:
            latest[key] = row_status
    return latest


def _apply_slots(slots):
    """Đồng bộ tập phần việc đang mở với danh sách phân công vừa đọc."""
    desired = {
        (slot['source_type'], slot['source_id'], slot['user_id']): slot
        for slot in slots
    }
    existing = {
        (row.source_type, row.source_id, row.assignee_id): row
        for row in StaffTask.objects.filter(status__in=OPEN)
    }
    latest_status = _latest_status_map(slots)
    now = timezone.now()
    for key, row in existing.items():
        if key in desired:
            continue
        row.status = StaffTask.STATUS_CANCELLED
        row.updated_at = now
        row.save(update_fields=['status', 'updated_at'])

    for key, slot in desired.items():
        row = existing.get(key)
        if row is None and latest_status.get(key) == StaffTask.STATUS_DONE:
            continue
        if row is None:
            try:
                with transaction.atomic():
                    StaffTask.objects.create(
                        source_type=slot['source_type'],
                        source_id=slot['source_id'],
                        assignee_id=slot['user_id'],
                        role=slot['role'],
                        status=StaffTask.STATUS_ASSIGNED,
                        title=slot['title'],
                        site_name=slot['site_name'],
                        summary=slot['summary'],
                        start_at=slot['start_at'],
                        due_at=slot['due_at'],
                    )
            except IntegrityError:
                row = StaffTask.objects.filter(
                    source_type=slot['source_type'],
                    source_id=slot['source_id'],
                    assignee_id=slot['user_id'],
                    status__in=OPEN,
                ).first()
        if row is None:
            continue
        dirty = []
        for field in ('role', 'title', 'site_name', 'summary', 'start_at', 'due_at'):
            if getattr(row, field) != slot[field]:
                setattr(row, field, slot[field])
                dirty.append(field)
        if dirty:
            row.save(update_fields=dirty + ['updated_at'])


def _as_local_date(value):
    if value is None:
        return None
    if isinstance(value, datetime):
        if timezone.is_aware(value):
            return timezone.localtime(value).date()
        return value.date()
    if isinstance(value, date):
        return value
    return None


def _excluded_keys(raw):
    keys = set()
    if not isinstance(raw, list):
        return keys
    for item in raw:
        text = str(item or '')[:10]
        try:
            date.fromisoformat(text)
        except ValueError:
            continue
        keys.add(text)
    return keys


def _pair_dates(rows):
    grouped = {}
    for source_id, work_date in rows:
        day = _as_local_date(work_date)
        if day is None:
            continue
        grouped.setdefault(source_id, set()).add(day.isoformat())
    return {source_id: sorted(days) for source_id, days in grouped.items()}


def _fallback_work_dates(start, end, excluded, today):
    """Khoảng phiếu khi chưa có bảng ngày. Bỏ ngày tạm ngưng."""
    start_day = _as_local_date(start)
    end_day = _as_local_date(end) or start_day
    if start_day is None:
        return []
    if end_day < start_day:
        start_day, end_day = end_day, start_day
    window_from = today - timedelta(days=1)
    window_to = today + timedelta(days=21)
    dates = []
    cursor = max(start_day, window_from)
    last = min(end_day, window_to)
    while cursor <= last:
        key = cursor.isoformat()
        if key not in excluded:
            dates.append(key)
        cursor += timedelta(days=1)
    today_key = today.isoformat()
    if not any(item >= today_key for item in dates):
        cursor = min(end_day, today - timedelta(days=1))
        while cursor >= start_day:
            key = cursor.isoformat()
            if key not in excluded:
                if key not in dates:
                    dates.append(key)
                break
            cursor -= timedelta(days=1)
    if not dates and start_day > today:
        cursor = start_day
        while cursor <= end_day:
            key = cursor.isoformat()
            if key not in excluded:
                dates.append(key)
                break
            cursor += timedelta(days=1)
    return sorted(set(dates))


def _clip_work_dates(dates, today):
    if len(dates) <= 90:
        return dates
    start = (today - timedelta(days=30)).isoformat()
    end = (today + timedelta(days=60)).isoformat()
    window = [item for item in dates if start <= item <= end]
    past = [item for item in dates if item < today.isoformat()]
    future = [item for item in dates if item > today.isoformat()]
    if past and (not window or window[0] > past[-1]):
        window = [past[-1], *window]
    if future and (not window or window[-1] < future[0]):
        window = [*window, future[0]]
    return window


def assignment_staff():
    """Nhân viên phân công: hồ sơ nhân viên (services/people) phòng Kỹ thuật hoặc Đội ngoài, đang làm."""
    from app.services.people import staff_profiles
    return staff_profiles(departments=TECH_DEPARTMENTS)


def executor_rows(ids, *, work_date=None):
    """(khóa (nguồn, id), ngày, user_id) trên lưới phân công theo ngày.

    ids = {source_type: set(source_id)}; work_date lọc một ngày (None = mọi ngày).
    """
    day_filter = {'work_date': work_date} if work_date else {}
    construction_ids = ids.get(StaffTask.SOURCE_CONSTRUCTION)
    if construction_ids:
        for source_id, user_id, day in ConstructionWorkDailyStaffing.objects.filter(
            **day_filter,
            construction_work_id__in=construction_ids,
        ).values_list('construction_work_id', 'user_id', 'work_date'):
            yield (StaffTask.SOURCE_CONSTRUCTION, source_id), day, user_id

    maintenance_ids = ids.get(StaffTask.SOURCE_MAINTENANCE)
    if maintenance_ids:
        for source_id, user_id, day in PersonnelTaskDailyStaffing.objects.filter(
            **day_filter,
            personnel_task_id__in=maintenance_ids,
        ).values_list('personnel_task_id', 'user_id', 'work_date'):
            yield (StaffTask.SOURCE_MAINTENANCE, source_id), day, user_id

    incident_ids = ids.get(StaffTask.SOURCE_INCIDENT)
    if incident_ids:
        link = {}
        for task_id, incident_id in PersonnelTask.objects.filter(
            incident_id__in=incident_ids,
            work_type='incident',
        ).exclude(status__in=['cancelled', 'deleted', 'inactive']).order_by('id').values_list('id', 'incident_id'):
            link[incident_id] = task_id
        if link:
            task_to_incident = {task_id: incident_id for incident_id, task_id in link.items()}
            for task_id, user_id, day in PersonnelTaskDailyStaffing.objects.filter(
                **day_filter,
                personnel_task_id__in=set(task_to_incident),
            ).values_list('personnel_task_id', 'user_id', 'work_date'):
                incident_id = task_to_incident.get(task_id)
                if incident_id:
                    yield (StaffTask.SOURCE_INCIDENT, incident_id), day, user_id

    repair_ids = ids.get(StaffTask.SOURCE_REPAIR)
    if repair_ids:
        for source_id, user_id, day in RepairDailyStaffing.objects.filter(
            **day_filter,
            repair_id__in=repair_ids,
        ).values_list('repair_id', 'user_id', 'work_date'):
            yield (StaffTask.SOURCE_REPAIR, source_id), day, user_id

    project_ids = ids.get(StaffTask.SOURCE_PROJECT)
    if project_ids:
        for source_id, user_id, day in ProjectTaskDailyStaffing.objects.filter(
            **day_filter,
            task__project_id__in=project_ids,
        ).values_list('task__project_id', 'user_id', 'work_date'):
            yield (StaffTask.SOURCE_PROJECT, source_id), day, user_id


def executors_for_tasks(tasks):
    """Người thực hiện đúng ngày trên bảng phân công.

    Không lấy danh sách nhân viên chung của phiếu.
    """
    if not tasks:
        return {}
    ids = {
        StaffTask.SOURCE_CONSTRUCTION: set(),
        StaffTask.SOURCE_MAINTENANCE: set(),
        StaffTask.SOURCE_INCIDENT: set(),
        StaffTask.SOURCE_REPAIR: set(),
        StaffTask.SOURCE_PROJECT: set(),
    }
    for task in tasks:
        if task.source_type in ids:
            ids[task.source_type].add(task.source_id)
    dated = {}
    for key, day, user_id in executor_rows(ids):
        if not user_id or day is None:
            continue
        iso = day.isoformat() if hasattr(day, 'isoformat') else str(day)[:10]
        bucket = dated.setdefault(key, {})
        users = bucket.setdefault(iso, [])
        if user_id not in users:
            users.append(user_id)

    all_ids = {uid for days in dated.values() for users in days.values() for uid in users}
    names = {
        row['id']: (row['full_name'] or '').strip()
        for row in User.objects.filter(pk__in=all_ids).values('id', 'full_name')
    } if all_ids else {}
    result = {}
    for key, days in dated.items():
        rendered = {}
        for iso, user_ids in days.items():
            ordered = sorted({names[uid] for uid in user_ids if names.get(uid)}, key=str.casefold)
            if ordered:
                rendered[iso] = ordered
        if rendered:
            result[key] = rendered
    return result


def executor_dates_for_user(user):
    """Ngày người này có tên trên bảng phân công, kể cả khi không phải người phụ trách."""
    ids = task_subject_ids(user)
    if not ids:
        return {}
    found = {}

    def add(source_type, source_id, work_date):
        day = _as_local_date(work_date)
        if day is None or not source_id:
            return
        found.setdefault((source_type, source_id), set()).add(day.isoformat())

    for source_id, work_date in ConstructionWorkDailyStaffing.objects.filter(
        user_id__in=ids,
    ).values_list('construction_work_id', 'work_date'):
        add(StaffTask.SOURCE_CONSTRUCTION, source_id, work_date)
    for source_id, work_date in PersonnelTaskDailyStaffing.objects.filter(
        user_id__in=ids,
        personnel_task__work_type='maintenance',
    ).values_list('personnel_task_id', 'work_date'):
        add(StaffTask.SOURCE_MAINTENANCE, source_id, work_date)
    incident_rows = PersonnelTaskDailyStaffing.objects.filter(
        user_id__in=ids,
        personnel_task__work_type='incident',
    ).values_list('personnel_task__incident_id', 'work_date')
    for source_id, work_date in incident_rows:
        add(StaffTask.SOURCE_INCIDENT, source_id, work_date)
    for source_id, work_date in RepairDailyStaffing.objects.filter(
        user_id__in=ids,
    ).values_list('repair_id', 'work_date'):
        add(StaffTask.SOURCE_REPAIR, source_id, work_date)
    for source_id, work_date in ProjectTaskDailyStaffing.objects.filter(
        user_id__in=ids,
    ).values_list('task__project_id', 'work_date'):
        add(StaffTask.SOURCE_PROJECT, source_id, work_date)
    return {key: sorted(days) for key, days in found.items()}


def ot_plan_sources_for_user(user):
    """Phiếu mà người này có ô Tăng ca (OT kế hoạch) — kể cả khi không có ca nào trên lưới («Chỉ OT»).

    Tách khỏi executor_dates_for_user: ngày OT không phải ngày có ca, không được tính là ngày làm.
    """
    from app.models import OvertimePlanCell

    ids = task_subject_ids(user)
    if not ids:
        return set()
    return set(OvertimePlanCell.objects.filter(user_id__in=ids).values_list('source_type', 'source_id').distinct())


def tasks_as_executor(user, *, statuses, source_type='', source_id=None):
    """Phiếu của người phụ trách khác, trên những ngày user được phân công thực hiện."""
    scope = executor_dates_for_user(user)
    for key in ot_plan_sources_for_user(user):
        scope.setdefault(key, [])
    if source_type:
        scope = {key: days for key, days in scope.items() if key[0] == source_type}
    if source_id:
        try:
            wanted = int(source_id)
        except (TypeError, ValueError):
            wanted = None
        scope = {key: days for key, days in scope.items() if key[1] == wanted}
    if not scope:
        return []
    query = Q()
    for kind, sid in scope:
        query |= Q(source_type=kind, source_id=sid)
    rows = StaffTask.objects.filter(query, status__in=statuses).exclude(
        assignee_id__in=task_subject_ids(user),
    ).select_related('assignee', 'handed_over_to').order_by('id')
    picked = {}
    for task in rows:
        key = (task.source_type, task.source_id)
        current = picked.get(key)
        if current is None or (task.role == StaffTask.ROLE_LEAD and current.role != StaffTask.ROLE_LEAD):
            picked[key] = task
    tasks = list(picked.values())
    for task in tasks:
        task.viewer_role = 'executor'
    return tasks


def work_dates_for_tasks(tasks):
    """Ngày thực sự có trên bảng phân công của từng phiếu.

    Đã lập lịch theo ngày thì chỉ những ngày có người. Ngày tạm ngưng bị loại.
    Phiếu chưa có bảng ngày thì dùng khoảng thời gian, trừ ngày tạm ngưng.
    """
    if not tasks:
        return {}
    today = timezone.localdate()
    ids = {StaffTask.SOURCE_CONSTRUCTION: set(), StaffTask.SOURCE_MAINTENANCE: set(), StaffTask.SOURCE_INCIDENT: set(), StaffTask.SOURCE_REPAIR: set(), StaffTask.SOURCE_PROJECT: set()}
    for task in tasks:
        if task.source_type in ids:
            ids[task.source_type].add(task.source_id)

    daily = {}
    bounds = {}

    construction_ids = ids[StaffTask.SOURCE_CONSTRUCTION]
    if construction_ids:
        daily.update({
            (StaffTask.SOURCE_CONSTRUCTION, source_id): days
            for source_id, days in _pair_dates(
                ConstructionWorkDailyStaffing.objects.filter(
                    construction_work_id__in=construction_ids,
                ).values_list('construction_work_id', 'work_date')
            ).items()
        })
        for row in ConstructionWork.objects.filter(pk__in=construction_ids).only(
            'id', 'start_date', 'end_date', 'excluded_dates',
        ):
            bounds[(StaffTask.SOURCE_CONSTRUCTION, row.id)] = (
                row.start_date, row.end_date, _excluded_keys(row.excluded_dates),
            )

    maintenance_ids = ids[StaffTask.SOURCE_MAINTENANCE]
    if maintenance_ids:
        daily.update({
            (StaffTask.SOURCE_MAINTENANCE, source_id): days
            for source_id, days in _pair_dates(
                PersonnelTaskDailyStaffing.objects.filter(
                    personnel_task_id__in=maintenance_ids,
                ).values_list('personnel_task_id', 'work_date')
            ).items()
        })
        for row in PersonnelTask.objects.filter(pk__in=maintenance_ids).only(
            'id', 'execution_date', 'end_date', 'excluded_dates',
        ):
            bounds[(StaffTask.SOURCE_MAINTENANCE, row.id)] = (
                row.execution_date, row.end_date, _excluded_keys(row.excluded_dates),
            )

    incident_ids = ids[StaffTask.SOURCE_INCIDENT]
    if incident_ids:
        link = {}
        for task_id, incident_id in PersonnelTask.objects.filter(
            incident_id__in=incident_ids,
            work_type='incident',
        ).exclude(status__in=['cancelled', 'deleted', 'inactive']).order_by('id').values_list('id', 'incident_id'):
            link[incident_id] = task_id
        task_dates = _pair_dates(
            PersonnelTaskDailyStaffing.objects.filter(
                personnel_task_id__in=set(link.values()),
            ).values_list('personnel_task_id', 'work_date')
        ) if link else {}
        for incident_id, task_id in link.items():
            days = task_dates.get(task_id)
            if days:
                daily[(StaffTask.SOURCE_INCIDENT, incident_id)] = days
        for row in Incident.objects.filter(pk__in=incident_ids).only(
            'id', 'execution_start', 'execution_end', 'excluded_dates',
        ):
            bounds[(StaffTask.SOURCE_INCIDENT, row.id)] = (
                row.execution_start, row.execution_end, _excluded_keys(row.excluded_dates),
            )

    repair_ids = ids[StaffTask.SOURCE_REPAIR]
    if repair_ids:
        daily.update({
            (StaffTask.SOURCE_REPAIR, source_id): days
            for source_id, days in _pair_dates(
                RepairDailyStaffing.objects.filter(repair_id__in=repair_ids).values_list('repair_id', 'work_date')
            ).items()
        })
        for row in Repair.objects.filter(pk__in=repair_ids).only(
            'id', 'receive_date', 'expected_return_date', 'actual_return_date', 'excluded_dates',
        ):
            bounds[(StaffTask.SOURCE_REPAIR, row.id)] = (
                row.receive_date,
                row.actual_return_date or row.expected_return_date,
                _excluded_keys(row.excluded_dates),
            )

    project_ids = ids[StaffTask.SOURCE_PROJECT]
    if project_ids:
        daily.update({
            (StaffTask.SOURCE_PROJECT, source_id): days
            for source_id, days in _pair_dates(
                ProjectTaskDailyStaffing.objects.filter(
                    task__project_id__in=project_ids,
                ).values_list('task__project_id', 'work_date')
            ).items()
        })
        for row in Project.objects.filter(pk__in=project_ids).only(
            'id', 'start_date', 'planned_end_date', 'actual_end_date',
        ):
            bounds[(StaffTask.SOURCE_PROJECT, row.id)] = (
                row.start_date,
                row.planned_end_date or row.actual_end_date,
                set(),
            )

    result = {}
    for task in tasks:
        key = (task.source_type, task.source_id)
        start, end, excluded = bounds.get(key, (task.start_at, task.due_at, set()))
        chosen = [day for day in daily.get(key, []) if day not in excluded]
        if key not in daily:
            chosen = _fallback_work_dates(start, end, excluded, today)
        result[key] = _clip_work_dates(chosen, today)
    return result


# Phiếu đã xác nhận hoàn thành trên trang nguồn. Hủy phiếu thì không tính là đã xong.
FINISHED_SOURCE_STATUS = {
    StaffTask.SOURCE_CONSTRUCTION: ('completed',),
    StaffTask.SOURCE_MAINTENANCE: ('completed', 'done'),
    StaffTask.SOURCE_INCIDENT: ('resolved', 'closed'),
    StaffTask.SOURCE_REPAIR: ('completed', 'returned'),
}


def _finished_leaders(source_type, source_ids):
    """{id phiếu: leader_id} của các phiếu đã hoàn thành trong tập id."""
    if not source_ids:
        return {}
    statuses = FINISHED_SOURCE_STATUS.get(source_type)
    if not statuses:
        return {}
    if source_type == StaffTask.SOURCE_CONSTRUCTION:
        rows = ConstructionWork.objects.filter(pk__in=source_ids, status__in=statuses)
    elif source_type == StaffTask.SOURCE_MAINTENANCE:
        rows = PersonnelTask.objects.filter(
            pk__in=source_ids, work_type='maintenance', status__in=statuses,
        )
    elif source_type == StaffTask.SOURCE_INCIDENT:
        rows = Incident.objects.filter(pk__in=source_ids, status__in=statuses)
    elif source_type == StaffTask.SOURCE_REPAIR:
        rows = Repair.objects.filter(pk__in=source_ids, status__in=statuses)
    else:
        return {}
    return dict(rows.values_list('id', 'leader_id'))


def settle_finished_sources(source_type=None, source_id=None):
    """Ghi việc đang giữ thành Đã xong khi phiếu nguồn đã được xác nhận hoàn thành.

    Việc của người phụ trách bị hủy nhầm ở lần đồng bộ trước cũng được ghi lại,
    nếu người đó vẫn là người phụ trách của phiếu đã hoàn thành.
    """
    kinds = [source_type] if source_type else list(FINISHED_SOURCE_STATUS)
    now = timezone.now()
    changed = 0
    alive_statuses = (
        StaffTask.STATUS_ASSIGNED,
        StaffTask.STATUS_IN_PROGRESS,
        StaffTask.STATUS_DONE,
        StaffTask.STATUS_HANDED_OVER,
    )
    for kind in kinds:
        if kind not in FINISHED_SOURCE_STATUS:
            continue
        open_rows = StaffTask.objects.filter(source_type=kind, status__in=OPEN)
        cancelled_rows = StaffTask.objects.filter(
            source_type=kind, status=StaffTask.STATUS_CANCELLED,
        )
        if source_id is not None:
            open_rows = open_rows.filter(source_id=source_id)
            cancelled_rows = cancelled_rows.filter(source_id=source_id)
        open_rows = list(open_rows)
        cancelled_rows = list(cancelled_rows.order_by('id'))
        leaders = _finished_leaders(kind, {row.source_id for row in open_rows + cancelled_rows})
        if not leaders:
            continue
        for row in open_rows:
            if row.source_id not in leaders:
                continue
            row.status = StaffTask.STATUS_DONE
            if row.completed_at is None:
                row.completed_at = now
            row.save(update_fields=['status', 'completed_at', 'updated_at'])
            changed += 1
        latest_cancelled = {}
        for row in cancelled_rows:
            leader_id = leaders.get(row.source_id)
            if leader_id is None or row.assignee_id != leader_id:
                continue
            latest_cancelled[(row.source_id, row.assignee_id)] = row
        if not latest_cancelled:
            continue
        alive = set(
            StaffTask.objects.filter(
                source_type=kind,
                source_id__in={key[0] for key in latest_cancelled},
                status__in=alive_statuses,
            ).values_list('source_id', 'assignee_id')
        )
        for key, row in latest_cancelled.items():
            if key in alive:
                continue
            row.status = StaffTask.STATUS_DONE
            if row.completed_at is None:
                row.completed_at = now
            row.save(update_fields=['status', 'completed_at', 'updated_at'])
            changed += 1
    return changed


def _existing_source_ids(source_type, source_ids):
    """Tập id phiếu nguồn còn tồn tại trong số id cho trước."""
    if not source_ids:
        return set()
    if source_type == StaffTask.SOURCE_CONSTRUCTION:
        qs = ConstructionWork.objects.filter(pk__in=source_ids)
    elif source_type == StaffTask.SOURCE_MAINTENANCE:
        qs = PersonnelTask.objects.filter(pk__in=source_ids, work_type='maintenance')
    elif source_type == StaffTask.SOURCE_INCIDENT:
        qs = Incident.objects.filter(pk__in=source_ids)
    elif source_type == StaffTask.SOURCE_REPAIR:
        qs = Repair.objects.filter(pk__in=source_ids)
    elif source_type == StaffTask.SOURCE_PROJECT:
        qs = Project.objects.filter(pk__in=source_ids)
    else:
        return set(source_ids)
    return set(qs.values_list('id', flat=True))


def purge_source_tasks(source_type, source_id):
    """Phiếu nguồn bị xóa → bỏ mọi việc của nó trên Bảng công việc (kể cả việc đã xong / đã hủy).

    Ảnh, ghi chú ngày và phiếu OT chỉ trỏ tới StaffTask bằng SET_NULL nên không mất.
    """
    return StaffTask.objects.filter(source_type=source_type, source_id=source_id).delete()[0]


def purge_orphan_tasks():
    """Dọn việc mà phiếu nguồn không còn (xóa trước khi có signal, hoặc xóa bằng SQL thẳng)."""
    removed = 0
    for source_type, _label in StaffTask.SOURCE_CHOICES:
        ids = set(
            StaffTask.objects.filter(source_type=source_type)
            .values_list('source_id', flat=True).distinct()
        )
        missing = ids - _existing_source_ids(source_type, ids)
        if missing:
            removed += StaffTask.objects.filter(
                source_type=source_type, source_id__in=missing,
            ).delete()[0]
    return removed


def sync_open_sources():
    """Quét phiếu đang mở và hủy task không còn người được giao."""
    purge_orphan_tasks()
    settle_finished_sources()
    works = ConstructionWork.objects.exclude(status__in=CLOSED_CONSTRUCTION)
    tasks = PersonnelTask.objects.filter(work_type='maintenance').exclude(
        from_execution_plan=True,
    ).exclude(
        status__in=CLOSED_MAINTENANCE,
    ).select_related('building', 'system_type')
    incidents = list(
        Incident.objects.exclude(status__in=CLOSED_INCIDENT).select_related('building')
    )
    repairs = Repair.objects.exclude(status__in=CLOSED_REPAIR).select_related('equipment')
    projects = Project.objects.exclude(project_manager_id=None).select_related('building')
    slots = []
    slots.extend(_construction_slots(works))
    slots.extend(_maintenance_slots(tasks))
    slots.extend(_incident_slots(incidents))
    slots.extend(_repair_slots(repairs))
    slots.extend(_project_slots(projects))
    _apply_slots(slots)
    _align_project_staff_status()
    settle_done_incidents()
    return len(slots)


def sync_source(source_type, source_id):
    """Đồng bộ một phiếu sau khi phân công thay đổi. Các phiếu khác giữ nguyên."""
    source_id = int(source_id)
    if source_type in dict(StaffTask.SOURCE_CHOICES) and not _existing_source_ids(source_type, {source_id}):
        purge_source_tasks(source_type, source_id)
        return 0
    settle_finished_sources(source_type, source_id)
    if source_type == StaffTask.SOURCE_CONSTRUCTION:
        works = ConstructionWork.objects.filter(pk=source_id)
        slots = _construction_slots(works)
    elif source_type == StaffTask.SOURCE_MAINTENANCE:
        tasks = PersonnelTask.objects.filter(pk=source_id).select_related('building', 'system_type')
        slots = _maintenance_slots(tasks)
    elif source_type == StaffTask.SOURCE_INCIDENT:
        incidents = list(Incident.objects.filter(pk=source_id).select_related('building'))
        slots = _incident_slots(incidents)
    elif source_type == StaffTask.SOURCE_REPAIR:
        repairs = Repair.objects.filter(pk=source_id).select_related('equipment')
        slots = _repair_slots(repairs)
    elif source_type == StaffTask.SOURCE_PROJECT:
        projects = Project.objects.filter(pk=source_id).select_related('building')
        slots = _project_slots(projects)
    else:
        return 0

    desired_users = {slot['user_id'] for slot in slots}
    now = timezone.now()
    stale = StaffTask.objects.filter(
        source_type=source_type,
        source_id=source_id,
        status__in=OPEN,
    )
    if desired_users:
        stale = stale.exclude(assignee_id__in=desired_users)
    stale.update(status=StaffTask.STATUS_CANCELLED, updated_at=now)

    existing = {
        row.assignee_id: row
        for row in StaffTask.objects.filter(
            source_type=source_type,
            source_id=source_id,
            status__in=OPEN,
        )
    }
    latest_status = _latest_status_map(slots)
    for slot in slots:
        key = (slot['source_type'], slot['source_id'], slot['user_id'])
        row = existing.get(slot['user_id'])
        if row is None and latest_status.get(key) == StaffTask.STATUS_DONE:
            continue
        if row is None:
            try:
                with transaction.atomic():
                    StaffTask.objects.create(
                        source_type=slot['source_type'],
                        source_id=slot['source_id'],
                        assignee_id=slot['user_id'],
                        role=slot['role'],
                        status=StaffTask.STATUS_ASSIGNED,
                        title=slot['title'],
                        site_name=slot['site_name'],
                        summary=slot['summary'],
                        start_at=slot['start_at'],
                        due_at=slot['due_at'],
                    )
            except IntegrityError:
                pass
            continue
        dirty = []
        for field in ('role', 'title', 'site_name', 'summary', 'start_at', 'due_at'):
            if getattr(row, field) != slot[field]:
                setattr(row, field, slot[field])
                dirty.append(field)
        if dirty:
            row.save(update_fields=dirty + ['updated_at'])
    if source_type == StaffTask.SOURCE_PROJECT:
        _align_project_staff_status([source_id])
    return len(slots)


def reassign_source(source_type, source_id, from_user_id, to_user_id):
    """Bàn giao Người phụ trách. Danh sách người thực hiện trên phiếu giữ nguyên."""
    if source_type == StaffTask.SOURCE_CONSTRUCTION:
        work = ConstructionWork.objects.filter(pk=source_id).first()
        if work is None:
            raise StaffTaskError('Không tìm thấy hạng mục nhỏ.')
        if work.leader_id not in (None, from_user_id):
            raise StaffTaskError('Phiếu đã có người phụ trách khác.')
        work.leader_id = to_user_id
        work.save(update_fields=['leader', 'updated_at'])
        return

    if source_type == StaffTask.SOURCE_MAINTENANCE:
        task = PersonnelTask.objects.filter(pk=source_id, work_type='maintenance').first()
        if task is None:
            raise StaffTaskError('Không tìm thấy công việc bảo trì.')
        if task.leader_id not in (None, from_user_id):
            raise StaffTaskError('Phiếu đã có người phụ trách khác.')
        task.leader_id = to_user_id
        task.save(update_fields=['leader', 'updated_at'])
        return

    if source_type == StaffTask.SOURCE_INCIDENT:
        incident = Incident.objects.filter(pk=source_id).first()
        if incident is None:
            raise StaffTaskError('Không tìm thấy sự cố.')
        if incident.leader_id not in (None, from_user_id):
            raise StaffTaskError('Phiếu đã có người phụ trách khác.')
        incident.leader_id = to_user_id
        incident.save(update_fields=['leader', 'updated_at'])
        PersonnelTask.objects.filter(incident_id=incident.id, leader_id=from_user_id).update(
            leader_id=to_user_id,
            updated_at=timezone.now(),
        )
        return

    if source_type == StaffTask.SOURCE_REPAIR:
        repair = Repair.objects.filter(pk=source_id).first()
        if repair is None:
            raise StaffTaskError('Không tìm thấy phiếu sửa chữa.')
        if repair.leader_id not in (None, from_user_id):
            raise StaffTaskError('Phiếu đã có người phụ trách khác.')
        repair.leader_id = to_user_id
        repair.save(update_fields=['leader', 'updated_at'])
        return

    if source_type == StaffTask.SOURCE_PROJECT:
        project = Project.objects.filter(pk=source_id).first()
        if project is None:
            raise StaffTaskError('Không tìm thấy dự án.')
        if project.project_manager_id not in (None, from_user_id):
            raise StaffTaskError('Dự án đã có người phụ trách khác.')
        project.project_manager_id = to_user_id
        project.save(update_fields=['project_manager', 'updated_at'])
        return

    raise StaffTaskError('Nguồn công việc không hợp lệ.')


def _bump_incidents_list_cache():
    try:
        from django.core.cache import cache

        key = 'mo:incidents_cache_ver'
        try:
            cache.incr(key)
        except Exception:
            cache.set(key, int(timezone.now().timestamp()), timeout=None)
    except Exception:
        logger.exception('incidents cache bump failed')


def _bump_schedule_caches():
    try:
        from django.core.cache import cache
        from app.services.dashboard_schedule_cache import bump_dashboard_schedule_cache_version

        bump_dashboard_schedule_cache_version()
        current = int(cache.get('mo:from_schedules:ver') or 0)
        cache.set('mo:from_schedules:ver', current + 1, timeout=None)
    except Exception:
        logger.exception('schedule cache bump failed')


def _set_linked_incident_task(incident, status):
    from app.services.incident_workflow import get_linked_personnel_task

    linked = get_linked_personnel_task(incident)
    if linked is None or linked.status in ('cancelled', 'deleted', 'inactive', status):
        return
    linked.status = status
    linked.save(update_fields=['status', 'updated_at'])


def _reflect_incident(task):
    incident = Incident.objects.filter(pk=task.source_id).first()
    if incident is None or incident.status == 'closed':
        return False
    previous = incident.status
    if task.status == StaffTask.STATUS_DONE:
        if previous in CLOSED_INCIDENT:
            return False
        from app.services.incident_workflow import complete_incident_work

        complete_incident_work(
            incident,
            solution=(task.progress_note or '').strip(),
            set_execution_end_now=True,
        )
        return True

    target = 'pending' if task.status == StaffTask.STATUS_ASSIGNED else 'in_progress'
    if previous == target:
        return False
    fields = ['status', 'updated_at']
    incident.status = target
    if previous == 'resolved':
        incident.resolved_at = None
        fields.append('resolved_at')
    if target == 'in_progress' and not incident.started_at:
        incident.started_at = timezone.now()
        fields.append('started_at')
    incident.save(update_fields=fields)
    _set_linked_incident_task(incident, target)
    return True


def _reflect_plain(qs, task_status, mapping, frozen):
    obj = qs.first()
    if obj is None or (obj.status or '') in frozen:
        return False
    target = mapping.get(task_status)
    if not target or obj.status == target:
        return False
    obj.status = target
    obj.save(update_fields=['status', 'updated_at'])
    return True


def reflect_source_status(task):
    """Đẩy trạng thái WorkFlow sang phiếu nguồn. Chỉ đổi trường trạng thái."""
    if task.source_type == StaffTask.SOURCE_PROJECT:
        return
    changed = False
    if task.source_type == StaffTask.SOURCE_INCIDENT:
        changed = _reflect_incident(task)
        if changed:
            _bump_incidents_list_cache()
    elif task.source_type == StaffTask.SOURCE_MAINTENANCE:
        changed = _reflect_plain(
            PersonnelTask.objects.filter(pk=task.source_id, work_type='maintenance'),
            task.status,
            {
                StaffTask.STATUS_ASSIGNED: 'pending',
                StaffTask.STATUS_IN_PROGRESS: 'in_progress',
                StaffTask.STATUS_DONE: 'completed',
            },
            {'cancelled', 'inactive', 'done'},
        )
    elif task.source_type == StaffTask.SOURCE_REPAIR:
        changed = _reflect_plain(
            Repair.objects.filter(pk=task.source_id),
            task.status,
            {
                StaffTask.STATUS_ASSIGNED: 'received',
                StaffTask.STATUS_IN_PROGRESS: 'in_progress',
                StaffTask.STATUS_DONE: 'completed',
            },
            {'returned', 'cancelled'},
        )
    elif task.source_type == StaffTask.SOURCE_CONSTRUCTION:
        changed = _reflect_plain(
            ConstructionWork.objects.filter(pk=task.source_id),
            task.status,
            {
                StaffTask.STATUS_ASSIGNED: 'pending',
                StaffTask.STATUS_IN_PROGRESS: 'in_progress',
                StaffTask.STATUS_DONE: 'completed',
            },
            {'cancelled'},
        )
    if changed:
        _bump_schedule_caches()


def settle_done_incidents():
    """Sự cố còn mở nhưng WorkFlow của người phụ trách đã hoàn thành.

    Bản assigned tạo lại sau một lần hoàn thành là phần việc trùng, không giữ phiếu mở.
    """
    done_rows = StaffTask.objects.filter(
        source_type=StaffTask.SOURCE_INCIDENT,
        status=StaffTask.STATUS_DONE,
    ).order_by('id')
    latest_done = {}
    for row in done_rows.iterator():
        latest_done[(row.source_id, row.assignee_id)] = row
    if not latest_done:
        return 0
    incidents = Incident.objects.filter(
        id__in={key[0] for key in latest_done},
    ).exclude(status__in=CLOSED_INCIDENT)
    now = timezone.now()
    count = 0
    for incident in incidents:
        task = latest_done.get((incident.id, incident.leader_id))
        if task is None:
            continue
        restarted = StaffTask.objects.filter(
            source_type=StaffTask.SOURCE_INCIDENT,
            source_id=incident.id,
            assignee_id=incident.leader_id,
            status=StaffTask.STATUS_IN_PROGRESS,
            id__gt=task.id,
        ).exists()
        if restarted:
            continue
        StaffTask.objects.filter(
            source_type=StaffTask.SOURCE_INCIDENT,
            source_id=incident.id,
            assignee_id=incident.leader_id,
            status=StaffTask.STATUS_ASSIGNED,
        ).update(status=StaffTask.STATUS_CANCELLED, updated_at=now)
        StaffTask.objects.filter(
            source_type=StaffTask.SOURCE_INCIDENT,
            source_id=incident.id,
            assignee_id=incident.leader_id,
            status=StaffTask.STATUS_DONE,
        ).exclude(pk=task.id).update(status=StaffTask.STATUS_CANCELLED, updated_at=now)
        reflect_source_status(task)
        count += 1
    return count


def _align_project_staff_status(project_ids=None):
    """Trạng thái WorkFlow của dự án đi theo trạng thái dự án, không gộp tên."""
    qs = Project.objects.exclude(project_manager_id=None)
    if project_ids is not None:
        qs = qs.filter(pk__in=project_ids)
    now = timezone.now()
    for project in qs.only('id', 'status', 'project_manager_id'):
        target = _project_staff_status(project.status)
        latest = (
            StaffTask.objects.filter(
                source_type=StaffTask.SOURCE_PROJECT,
                source_id=project.id,
                assignee_id=project.project_manager_id,
            )
            .exclude(status=StaffTask.STATUS_HANDED_OVER)
            .order_by('-id')
            .first()
        )
        if latest is None or latest.status == target:
            continue
        latest.status = target
        latest.completed_at = now if target == StaffTask.STATUS_DONE else None
        latest.save(update_fields=['status', 'completed_at', 'updated_at'])


def set_project_workflow_status(task, project_status, *, actor, progress_note=None):
    """Đổi trạng thái vận hành của dự án. Không nghiệm thu, không đóng."""
    if task.source_type != StaffTask.SOURCE_PROJECT:
        raise StaffTaskError('Không phải dự án.')
    if project_status not in PROJECT_WORKFLOW_STATUSES:
        raise StaffTaskError('Nghiệm thu và đóng dự án thực hiện trên trang dự án.')
    if task.status in (StaffTask.STATUS_HANDED_OVER, StaffTask.STATUS_CANCELLED):
        raise StaffTaskError('Việc đã bàn giao hoặc đã hủy, không đổi trạng thái.')
    if task.assignee_id not in task_subject_ids(actor) and not user_manages_tasks(actor):
        raise StaffTaskError('Bạn chỉ cập nhật việc của mình.')
    project = Project.objects.filter(pk=task.source_id).first()
    if project is None:
        raise StaffTaskError('Không tìm thấy dự án.')
    if project.status in PROJECT_DONE or project.status == 'cancelled':
        raise StaffTaskError('Dự án đã nghiệm thu, đóng hoặc hủy.')
    if project.project_manager_id != task.assignee_id:
        raise StaffTaskError('Người phụ trách trên dự án đã đổi.')
    if project.status != project_status:
        project.status = project_status
        project.save(update_fields=['status', 'updated_at'])
    if progress_note is not None:
        task.progress_note = _clip(progress_note, 2000)
        task.save(update_fields=['progress_note', 'updated_at'])
    _align_project_staff_status([project.id])
    task.refresh_from_db()
    return task


def _check_completion_time(task, completed_at):
    """Giờ «Hoàn thành lúc» nhập trên Bảng công việc: không sau bây giờ, không trước giờ bắt đầu của phiếu."""
    from app.services import work_completion as wc

    try:
        obj = wc.get_source(task.source_type, task.source_id)
        return wc.resolve_completed_at(
            wc.start_of(task.source_type, obj), wc.planned_end_of(task.source_type, obj),
            completed_at, strict=True,
        )
    except wc.CompletionError as exc:
        raise StaffTaskError(str(exc))


# ---------------------------------------------------------------- luật chuyển trạng thái (người dùng chốt 2026-11-27)
#
# Trước đây ba nút Chờ thực hiện / Đang làm / Hoàn thành chuyển qua lại tự do, bấm nhầm là mở lại việc đã xong (mất
# giờ hoàn thành đã xác nhận, KPI đổi, phiếu nguồn đổi theo). Nay:
# - Đi tới (Chờ → Đang làm → Hoàn thành, Chờ → Hoàn thành) như cũ.
# - Lùi Đang làm → Chờ thực hiện: chỉ khi việc chưa có dấu vết làm (ảnh hiện trường, «Đã làm ngày này», phiếu OT).
# - Hoàn thành → mở lại chỉ về Đang làm, bắt buộc lý do: người có quyền Sửa module nguồn / quản lý Bảng công việc
#   (Hạng mục nhỏ: quyền Xóa như trang nguồn), hoặc người phụ trách trong REOPEN_GRACE_MINUTES phút sau khi bấm
#   (bấm nhầm). Sửa chữa đã trả khách, Hạng mục đã chuyển bảo hành → không mở lại.
# - Hoàn thành → Chờ thực hiện: không bao giờ.
REOPEN_GRACE_MINUTES = 30


def back_block_reason(task):
    """Lý do không lùi Đang làm → Chờ thực hiện được (None = được)."""
    from app.models import OvertimeSession, WorkDailyNote, WorkPhoto

    key = {'source_type': task.source_type, 'source_id': task.source_id}
    if WorkPhoto.objects.filter(**key, deleted_at__isnull=True).exists():
        return 'Việc đã có ảnh hiện trường — không lùi về Chờ thực hiện.'
    if WorkDailyNote.objects.filter(**key, done_at__isnull=False).exists():
        return 'Việc đã có ngày được đánh dấu «Đã làm» — không lùi về Chờ thực hiện.'
    if OvertimeSession.objects.filter(**key).exclude(status=OvertimeSession.STATUS_CANCELLED).exists():
        return 'Việc đã có phiếu OT — không lùi về Chờ thực hiện.'
    return None


def _source_reopen_block(task):
    if task.source_type == StaffTask.SOURCE_REPAIR:
        if Repair.objects.filter(pk=task.source_id, status='returned').exists():
            return 'Phiếu sửa chữa đã trả khách — không mở lại.'
    if task.source_type == StaffTask.SOURCE_CONSTRUCTION:
        if ConstructionWork.objects.filter(pk=task.source_id, converted_to_warranty=True).exists():
            return 'Hạng mục đã chuyển bảo hành — không mở lại.'
    return None


def _can_reopen_as_manager(user, task):
    from app.permissions import is_scoped_role, user_has_module_action

    if is_scoped_role(user):
        return False
    if task.source_type == StaffTask.SOURCE_CONSTRUCTION:
        from app.services.construction_work_access import can_modify_completed_construction_work
        return can_modify_completed_construction_work(user)
    from app.services.work_completion import KINDS
    modules = KINDS.get(task.source_type, {}).get('modules', ())
    return any(user_has_module_action(user, module, 'edit') for module in modules) or user_manages_tasks(user)


def reopen_info(task, user, now=None):
    """(được mở lại?, lý do không được, hạn của người phụ trách hoặc None)."""
    now = now or timezone.now()
    if task.status != StaffTask.STATUS_DONE:
        return False, 'Việc chưa hoàn thành.', None
    block = _source_reopen_block(task)
    if block:
        return False, block, None
    if _can_reopen_as_manager(user, task):
        return True, None, None
    if task.assignee_id in task_subject_ids(user):
        done_at = task.completed_at or task.updated_at
        until = done_at + timedelta(minutes=REOPEN_GRACE_MINUTES) if done_at else None
        if until and now <= until:
            return True, None, until
        return False, (f'Quá {REOPEN_GRACE_MINUTES} phút sau khi hoàn thành — nhờ quản lý (quyền Sửa) mở lại.'), None
    return False, 'Cần quyền Sửa trang nguồn để mở lại việc đã hoàn thành.', None


def status_options(task, user, now=None):
    """Thao tác trạng thái cho khung chi tiết việc (FE chỉ hiện nút được phép; máy chủ vẫn kiểm lại khi lưu)."""
    back = {'allowed': False, 'reason': None}
    if task.status == StaffTask.STATUS_IN_PROGRESS:
        reason = back_block_reason(task)
        back = {'allowed': reason is None, 'reason': reason}
    allowed, reason, until = reopen_info(task, user, now)
    return {
        'back': back,
        'reopen': {'allowed': allowed, 'reason': reason, 'until': until.isoformat() if until else None},
        'grace_minutes': REOPEN_GRACE_MINUTES,
    }


def _log_status_back(actor, task, text):
    try:
        from app.models import ActivityLog
        from app.services.staff_task_notify import SOURCE_MODULES, _entity_label
        label, _ = _entity_label(task.source_type, task.source_id, task)
        ActivityLog.log(action='update', module=SOURCE_MODULES.get(task.source_type, 'assignments'),
                        object_name=label, object_id=task.source_id, description=text, user=actor)
    except Exception:
        logger.exception('status back log failed task=%s', task.id)


def set_task_status(task, status, *, actor, progress_note=None, completed_at=None, reason=None):
    """completed_at: «Hoàn thành lúc» người xác nhận nhập (services/work_completion.py); trống = luật mặc định.
    reason: lý do mở lại việc đã hoàn thành (bắt buộc khi Hoàn thành → Đang làm)."""
    if status not in (
        StaffTask.STATUS_ASSIGNED,
        StaffTask.STATUS_IN_PROGRESS,
        StaffTask.STATUS_DONE,
    ):
        raise StaffTaskError('Trạng thái không hợp lệ.')
    if task.source_type == StaffTask.SOURCE_PROJECT:
        raise StaffTaskError('Dự án dùng trạng thái riêng.')
    if task.status in (StaffTask.STATUS_HANDED_OVER, StaffTask.STATUS_CANCELLED):
        raise StaffTaskError('Việc đã bàn giao hoặc đã hủy, không đổi trạng thái.')
    previous = task.status
    reopening = previous == StaffTask.STATUS_DONE and status == StaffTask.STATUS_IN_PROGRESS
    # Mở lại: quyền theo reopen_info (Sửa module nguồn được mở lại cả khi không quản lý Bảng công việc)
    if not reopening and task.assignee_id not in task_subject_ids(actor) and not user_manages_tasks(actor):
        raise StaffTaskError('Bạn chỉ cập nhật việc của mình.')
    log_text = None
    if previous == StaffTask.STATUS_DONE and status == StaffTask.STATUS_ASSIGNED:
        raise StaffTaskError('Việc đã hoàn thành chỉ mở lại về Đang làm.')
    if reopening:
        reason = _clip((reason or '').strip(), 255)
        if not reason:
            raise StaffTaskError('Nhập lý do mở lại việc đã hoàn thành.')
        allowed, block, _ = reopen_info(task, actor)
        if not allowed:
            raise StaffTaskError(block)
        log_text = f'Mở lại việc đã hoàn thành (Hoàn thành → Đang làm). Lý do: {reason}'
    if previous == StaffTask.STATUS_IN_PROGRESS and status == StaffTask.STATUS_ASSIGNED:
        block = back_block_reason(task)
        if block:
            raise StaffTaskError(block)
        log_text = 'Lùi việc về Chờ thực hiện (Đang làm → Chờ thực hiện)'
    completion_at = None
    if status == StaffTask.STATUS_DONE and completed_at:
        completion_at = _check_completion_time(task, completed_at)
    task.status = status
    if progress_note is not None:
        task.progress_note = _clip(progress_note, 2000)
    if status != StaffTask.STATUS_DONE:
        task.completed_at = None
    elif previous != StaffTask.STATUS_DONE or task.completed_at is None:
        task.completed_at = timezone.now()
    task.save(update_fields=['status', 'progress_note', 'completed_at', 'updated_at'])
    from app.middleware.current_user import get_current_user, set_current_user

    # Signal chuông của phiếu nguồn lấy người thao tác từ current user (Telegram / test không có request).
    request_user = get_current_user()
    set_current_user(actor)
    try:
        if completion_at is not None:
            from app.services.work_completion import completion_override

            with completion_override(task.source_type, task.source_id, completion_at):
                reflect_source_status(task)
        else:
            reflect_source_status(task)
    finally:
        set_current_user(request_user)
    if log_text:
        _log_status_back(actor, task, log_text)
    if status == StaffTask.STATUS_DONE and previous != StaffTask.STATUS_DONE:
        # Chuông / thông báo đẩy «Hoàn thành» do phiếu nguồn phát (signals_bell, `<loại>_completed`)
        # khi reflect_source_status lưu trạng thái xong — ở đây chỉ ghi nhật ký, tránh báo hai lần.
        _notify_lead(
            'work_completed',
            actor=actor,
            source_type=task.source_type,
            source_id=task.source_id,
            task=task,
            bell=False,
        )
    return task


@transaction.atomic
def handover_task(task, to_user_id, *, actor, reason='', note=''):
    if task.status not in OPEN:
        raise StaffTaskError('Chỉ bàn giao việc chưa hoàn thành.')
    if task.assignee_id not in task_subject_ids(actor) and not user_manages_tasks(actor):
        raise StaffTaskError('Bạn chỉ bàn giao việc của mình.')
    try:
        to_user_id = int(to_user_id)
    except (TypeError, ValueError):
        raise StaffTaskError('Chọn người nhận bàn giao.')
    if to_user_id == task.assignee_id:
        raise StaffTaskError('Người nhận phải khác người đang giữ việc.')
    recipient = User.objects.filter(pk=to_user_id, status='active', is_terminated=False).first()
    if recipient is None:
        raise StaffTaskError('Người nhận không còn làm việc.')
    if task.source_type == StaffTask.SOURCE_PROJECT:
        from app.permissions import user_has_module_action
        if not user_has_module_action(recipient, 'projects', 'edit'):
            raise StaffTaskError('Dự án chỉ bàn giao cho người có quyền Sửa dự án.')
    else:
        # Người phụ trách luôn là hồ sơ nhân viên: tài khoản đăng nhập quy về hồ sơ đã liên kết.
        if recipient.staff_profile_id:
            recipient = User.objects.filter(
                pk=recipient.staff_profile_id, status='active', is_terminated=False,
            ).first()
        if recipient is None:
            raise StaffTaskError('Hồ sơ nhân viên của người nhận không còn làm việc.')
        if recipient.id == task.assignee_id:
            raise StaffTaskError('Người nhận phải khác người đang giữ việc.')
    reason = (reason or '').strip()
    if not reason:
        raise StaffTaskError('Nhập lý do bàn giao.')

    reassign_source(task.source_type, task.source_id, task.assignee_id, recipient.id)
    task.status = StaffTask.STATUS_HANDED_OVER
    task.handed_over_to = recipient
    task.handover_reason = _clip(reason, 2000)
    task.handover_note = _clip(note or '', 2000)
    task.handed_over_at = timezone.now()
    task.save(update_fields=[
        'status', 'handed_over_to', 'handover_reason', 'handover_note', 'handed_over_at', 'updated_at',
    ])
    sync_source(task.source_type, task.source_id)
    child = StaffTask.objects.filter(
        source_type=task.source_type,
        source_id=task.source_id,
        assignee_id=recipient.id,
        status__in=OPEN,
    ).first()
    if child is not None and child.parent_task_id != task.id:
        child.parent_task = task
        child.save(update_fields=['parent_task', 'updated_at'])
    return task, child


def user_can_see_source(user, source_type, source_id):
    if user_oversees_tasks(user):
        return True
    if StaffTask.objects.filter(
        assignee_id__in=task_subject_ids(user),
        source_type=source_type,
        source_id=source_id,
    ).exists():
        return True
    if (source_type, source_id) in executor_dates_for_user(user):
        return True
    try:
        sid = int(source_id)
    except (TypeError, ValueError):
        return False
    return (source_type, sid) in ot_plan_sources_for_user(user)


def _open_task_for(user, source_type, source_id):
    return StaffTask.objects.filter(
        assignee_id__in=task_subject_ids(user),
        source_type=source_type,
        source_id=source_id,
        status__in=OPEN,
    ).first()


def _date_in_task(task, work_date):
    # Ngày theo giờ địa phương: 00:00 ngày cuối (giờ VN) là 17:00 hôm trước theo UTC.
    start = _as_local_date(task.start_at)
    due = _as_local_date(task.due_at)
    if start and due and due < start:
        start, due = due, start
    if start and work_date < start:
        return False
    if due and work_date > due:
        return False
    if not start and not due:
        return work_date == timezone.localdate()
    return True


def _read_taken_at(image):
    try:
        raw = image.getexif()
    except Exception:
        return None
    text = raw.get(36867) or raw.get(306)
    if not text:
        return None
    try:
        parsed = datetime.strptime(str(text)[:19], '%Y:%m:%d %H:%M:%S')
    except ValueError:
        return None
    if timezone.is_naive(parsed):
        return timezone.make_aware(parsed, timezone.get_current_timezone())
    return parsed


def load_work_image(uploaded):
    """Mở ảnh tải lên → (ảnh RGB đã xoay đúng chiều và thu về MAX_EDGE, giờ chụp EXIF hoặc None)."""
    size = getattr(uploaded, 'size', None)
    if size and size > MAX_PHOTO_BYTES:
        raise StaffTaskError('Ảnh vượt 8 MB.')
    try:
        image = Image.open(uploaded)
        image.load()
    except (UnidentifiedImageError, OSError):
        raise StaffTaskError('File không phải ảnh JPEG, PNG hoặc WEBP.')
    taken_at = _read_taken_at(image)
    image = ImageOps.exif_transpose(image)
    if image.mode != 'RGB':
        image = image.convert('RGB')
    width, height = image.size
    edge = max(width, height) or 1
    if edge > MAX_EDGE:
        scale = MAX_EDGE / edge
        image = image.resize((max(1, int(width * scale)), max(1, int(height * scale))), Image.Resampling.LANCZOS)
    return image, taken_at


def prepare_work_image(uploaded):
    image, taken_at = load_work_image(uploaded)
    return encode_work_image(image) + (taken_at,)


def encode_work_image(image):
    """Ảnh RGB → (jpeg, thumb jpeg, rộng, cao, số byte, sha256)."""
    width, height = image.size
    buffer = io.BytesIO()
    image.save(buffer, format='JPEG', quality=82, optimize=True)
    data = buffer.getvalue()
    thumb = image.copy()
    thumb.thumbnail((THUMB_EDGE, THUMB_EDGE))
    thumb_buffer = io.BytesIO()
    thumb.save(thumb_buffer, format='JPEG', quality=75, optimize=True)
    checksum = hashlib.sha256(data).hexdigest()
    return data, thumb_buffer.getvalue(), width, height, len(data), checksum


def recent_done_task_for(user, source_type, source_id, minutes):
    """Việc của người này trên phiếu vừa Hoàn thành trong `minutes` phút (cho thêm ảnh sau khi xong)."""
    return StaffTask.objects.filter(
        assignee_id__in=task_subject_ids(user),
        source_type=source_type,
        source_id=source_id,
        status=StaffTask.STATUS_DONE,
        completed_at__gte=timezone.now() - timedelta(minutes=minutes),
    ).order_by('-completed_at').first()


def add_work_photo(user, *, source_type, source_id, work_date, phase, caption, uploaded, done_grace_minutes=0):
    """done_grace_minutes > 0: người phụ trách vừa hoàn thành việc vẫn thêm được ảnh hôm nay (Telegram)."""
    if source_type not in SOURCE_LABELS:
        raise StaffTaskError('Nguồn công việc không hợp lệ.')
    if phase not in PHASES:
        raise StaffTaskError('Giai đoạn ảnh không hợp lệ.')
    if not isinstance(work_date, date):
        raise StaffTaskError('Ngày ảnh không hợp lệ.')
    editor = user_manages_tasks(user)
    task = _open_task_for(user, source_type, source_id)
    finished = None
    if task is None and done_grace_minutes:
        finished = recent_done_task_for(user, source_type, source_id, done_grace_minutes)
    if not editor:
        if task is None and finished is None:
            raise StaffTaskError('Bạn không còn việc đang mở trên phiếu này.')
        if finished is not None and work_date != timezone.localdate():
            raise StaffTaskError('Sau khi hoàn thành chỉ thêm ảnh của hôm nay.')
        if task is not None and not _date_in_task(task, work_date):
            raise StaffTaskError('Chỉ thêm ảnh trong khoảng ngày của việc được giao.')
    count = WorkPhoto.objects.filter(
        source_type=source_type,
        source_id=source_id,
        work_date=work_date,
        uploaded_by=user,
        deleted_at__isnull=True,
    ).count()
    if count >= MAX_PHOTOS_PER_USER_DAY:
        raise StaffTaskError(f'Mỗi người tối đa {MAX_PHOTOS_PER_USER_DAY} ảnh một ngày trên một phiếu.')

    data, thumb, width, height, file_size, checksum, taken_at = prepare_work_image(uploaded)
    duplicate = WorkPhoto.objects.filter(
        source_type=source_type,
        source_id=source_id,
        work_date=work_date,
        checksum=checksum,
        deleted_at__isnull=True,
    ).first()
    if duplicate is not None:
        return duplicate

    if task is None:
        task = _open_task_for(user, source_type, source_id) or finished
    token = uuid.uuid4().hex
    if taken_at is None:
        taken_at = timezone.now()
    photo = WorkPhoto(
        source_type=source_type,
        source_id=source_id,
        staff_task=task,
        work_date=work_date,
        phase=phase,
        caption=_clip(caption, 300),
        taken_at=taken_at,
        uploaded_by=user,
        checksum=checksum,
        width=width,
        height=height,
        file_size=file_size,
    )
    photo.file.save(f'{token}.jpg', ContentFile(data), save=False)
    photo.thumb.save(f'{token}.jpg', ContentFile(thumb), save=False)
    photo.save()
    _touch_overtime(source_type, source_id)
    _notify_lead(
        'work_photo_uploaded',
        actor=user,
        source_type=source_type,
        source_id=source_id,
        task=task,
        work_date=work_date,
    )
    return photo


def delete_work_photo(photo, user):
    if photo.deleted_at is not None:
        return photo
    # 2026-11-16: chỉ vai trò có ô «Xóa ảnh» (tasks.delete, mặc định admin) — người tải lên không tự xóa,
    # ảnh là bằng chứng hiện trường / OT.
    if not user_can_delete_photos(user):
        raise StaffTaskError('Chỉ quản trị viên hoặc vai trò được cấp quyền «Xóa ảnh» ở Bảng công việc mới xóa được ảnh.')
    photo.deleted_at = timezone.now()
    photo.save(update_fields=['deleted_at'])
    return photo


def list_daily_notes(source_type, source_id):
    return WorkDailyNote.objects.filter(
        source_type=source_type,
        source_id=source_id,
    ).select_related('updated_by')


def _touch_overtime(source_type, source_id):
    """Ảnh / ghi chú mới = phiên OT đang mở của phiếu còn hoạt động (mốc tự đóng khi quên kết thúc)."""
    try:
        from app.services.overtime_sessions import touch_source
        touch_source(source_type, source_id)
    except Exception:
        logger.warning('overtime touch failed %s#%s', source_type, source_id, exc_info=True)


def save_daily_note(user, *, source_type, source_id, work_date, body):
    """Ghi chú tiến độ của một ngày trên phiếu. Ngày khác giữ nguyên."""
    if source_type not in SOURCE_LABELS:
        raise StaffTaskError('Nguồn công việc không hợp lệ.')
    if not isinstance(work_date, date):
        raise StaffTaskError('Ngày ghi chú không hợp lệ.')
    editor = user_manages_tasks(user)
    task = _open_task_for(user, source_type, source_id)
    if not editor:
        if task is None:
            raise StaffTaskError('Bạn không còn việc đang mở trên phiếu này.')
        if not _date_in_task(task, work_date):
            raise StaffTaskError('Chỉ ghi chú trong khoảng ngày của việc được giao.')
    text = _clip(body, 2000)
    if text:
        _touch_overtime(source_type, source_id)
    existing = WorkDailyNote.objects.filter(
        source_type=source_type,
        source_id=source_id,
        work_date=work_date,
    )
    note = existing.first()
    if not text:
        if note is not None and note.done_at:
            note.body = ''
            note.updated_by = user
            note.save(update_fields=['body', 'updated_by', 'updated_at'])
            return note
        existing.delete()
        return None
    if note is None:
        return WorkDailyNote.objects.create(
            source_type=source_type,
            source_id=source_id,
            work_date=work_date,
            body=text,
            updated_by=user,
        )
    note.body = text
    note.updated_by = user
    note.save(update_fields=['body', 'updated_by', 'updated_at'])
    return note


def mark_work_day(user, *, source_type, source_id, work_date, done):
    """Đánh dấu một ngày đã làm. Không đóng phiếu, trừ khi đó là ngày làm cuối."""
    if source_type not in SOURCE_LABELS:
        raise StaffTaskError('Nguồn công việc không hợp lệ.')
    if not isinstance(work_date, date):
        raise StaffTaskError('Ngày không hợp lệ.')
    if work_date > timezone.localdate():
        raise StaffTaskError('Chỉ đánh dấu hôm nay hoặc ngày đã qua.')
    editor = user_manages_tasks(user)
    task = _open_task_for(user, source_type, source_id)
    sample = task or StaffTask.objects.filter(source_type=source_type, source_id=source_id).first()
    scheduled = []
    if sample is not None:
        scheduled = work_dates_for_tasks([sample]).get((source_type, source_id), [])
    day_key = work_date.isoformat()
    if not editor:
        if task is None:
            raise StaffTaskError('Bạn không còn việc đang mở trên phiếu này.')
        if scheduled:
            if day_key not in scheduled:
                raise StaffTaskError('Ngày này không có trong lịch phân công.')
        elif not _date_in_task(task, work_date):
            raise StaffTaskError('Chỉ đánh dấu trong khoảng ngày của việc được giao.')
    elif scheduled and day_key not in scheduled:
        raise StaffTaskError('Ngày này không có trong lịch phân công.')
    existing = WorkDailyNote.objects.filter(
        source_type=source_type,
        source_id=source_id,
        work_date=work_date,
    )
    note = existing.first()
    was_done = note is not None and note.done_at is not None
    if not done:
        if note is None:
            return None, None
        note.done_at = None
        note.done_by = None
        note.updated_by = user
        if not (note.body or '').strip():
            note.delete()
            return None, None
        note.save(update_fields=['done_at', 'done_by', 'updated_by', 'updated_at'])
        return note, None
    now = timezone.now()
    if note is None:
        note = WorkDailyNote.objects.create(
            source_type=source_type,
            source_id=source_id,
            work_date=work_date,
            body='',
            done_at=now,
            done_by=user,
            updated_by=user,
        )
    else:
        note.done_at = now
        note.done_by = user
        note.updated_by = user
        note.save(update_fields=['done_at', 'done_by', 'updated_by', 'updated_at'])
    completed = None
    is_last = bool(scheduled) and day_key == scheduled[-1]
    if is_last and source_type != StaffTask.SOURCE_PROJECT:
        targets = StaffTask.objects.filter(
            source_type=source_type,
            source_id=source_id,
            status__in=OPEN,
        )
        for item in targets:
            if editor or item.assignee_id in task_subject_ids(user):
                completed = set_task_status(
                    item,
                    StaffTask.STATUS_DONE,
                    actor=user,
                    progress_note=(note.body or '').strip() or None,
                )
    if not was_done:
        _notify_lead(
            'work_day_done',
            actor=user,
            source_type=source_type,
            source_id=source_id,
            task=completed or task,
            work_date=work_date,
        )
    return note, completed


def _notify_lead(event_type, *, actor, source_type, source_id, task=None, work_date=None, bell=True):
    try:
        from app.services.staff_task_notify import notify_lead_action
        notify_lead_action(
            event_type,
            actor=actor,
            source_type=source_type,
            source_id=source_id,
            task=task,
            work_date=work_date,
            bell=bell,
        )
    except Exception:
        logger.exception('lead action notify failed type=%s', event_type)
