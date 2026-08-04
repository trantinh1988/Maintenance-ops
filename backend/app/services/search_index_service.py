"""Flat search-index payload for offline Bot Search FAB (<200KB target)."""
from __future__ import annotations

import re
from collections import defaultdict
from datetime import date, datetime, timedelta
from typing import Any, Optional

from dateutil.relativedelta import relativedelta
from django.db.models import Case, IntegerField, Q, Value, When
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from app.models import (
    Building,
    ConstructionWork,
    Equipment,
    EquipmentAsset,
    Incident,
    LeaveRequest,
    MaintenancePlanItem,
    MaintenanceReport,
    PersonnelTask,
    Project,
    Repair,
    User,
    WarrantyProject,
)
from app.services.construction_work_access import filter_construction_works_queryset_for_user
from app.services.project_access import filter_projects_queryset_for_user

TYPE_PROJECT = 'Dự án'
TYPE_CONSTRUCTION = 'Hạng mục nhỏ'
TYPE_MAINTENANCE = 'Bảo trì'
TYPE_MAINTENANCE_DUE = 'Bảo trì tới hạn'
TYPE_MAINTENANCE_OVERDUE = 'Bảo trì quá hạn'
TYPE_INCIDENT = 'Sự cố'
TYPE_REPAIR = 'Sửa chữa'
TYPE_EMPLOYEE = 'Nhân viên'
TYPE_LEAVE = 'Nghỉ phép'
TYPE_SCHEDULE = 'Lịch công tác'
TYPE_MAINT_HISTORY = 'Lịch sử bảo trì'
TYPE_MAINT_REPORT = 'Biên bản bảo trì'
TYPE_MAINT_BUILDING = 'Công trình bảo trì'
TYPE_EQUIPMENT = 'Thiết bị bảo trì'
TYPE_WARRANTY = 'Công trình bảo hành'
TYPE_INCIDENT_TASK = 'Công việc sự cố'
TYPE_MATERIAL = 'Vật tư'

STATUS_LABELS = {
    'planning': 'Lập kế hoạch',
    'in_progress': 'Đang thực hiện',
    'pending_acceptance': 'Chờ nghiệm thu',
    'accepted': 'Đã nghiệm thu',
    'closed': 'Đã đóng',
    'cancelled': 'Đã hủy',
    'pending': 'Chưa bắt đầu',
    'completed': 'Hoàn thành',
    'open': 'Mở',
    'resolved': 'Đã xử lý',
    'transferred': 'Đã chuyển',
    'received': 'Đã tiếp nhận',
    'returned': 'Đã trả',
    'planned': 'Đã lên kế hoạch',
    'done': 'Đã hoàn thành',
    'active': 'Đang hoạt động',
    'inactive': 'Ngưng',
    'due': 'Tới hạn',
    'overdue': 'Quá hạn',
    'PENDING': 'Chờ duyệt',
    'APPROVED': 'Đã duyệt',
    'REJECTED': 'Từ chối',
    'CANCELLED': 'Đã hủy',
    'terminated': 'Đã nghỉ việc',
    'maintenance': 'Bảo trì',
    'incident': 'Sự cố',
    'on_time': 'Đúng hạn',
    'late': 'Trễ',
    'early': 'Sớm',
    'pdf': 'PDF',
    'image': 'Ảnh',
    'in_stock': 'Trong kho',
    'allocated_project': 'Đang cấp dự án',
    'allocated_maintenance': 'Đang cấp bảo trì',
    'allocated_incident': 'Đang cấp sự cố',
    'allocated_construction': 'Đang cấp thi công',
    'allocated_personal': 'Đang cấp cá nhân',
    'under_repair': 'Đang sửa chữa',
    'pending_replacement': 'Chờ thay thế',
    'disposed': 'Đã thanh lý',
    'lost': 'Thất lạc',
    'warranty_active': 'Còn bảo hành',
    'warranty_expired': 'Hết bảo hành',
}

MAX_PER_TYPE = 80
MAX_DUE_OVERDUE = 25
MAX_HR = 35
MAX_SCHEDULE = 100
MAX_HISTORY = 50
MAX_REPORTS = 30
MAX_BUILDINGS = 40
MAX_EQUIPMENT = 40
MAX_WARRANTY = 35
MAX_INCIDENT_TASK = 40
MAX_MATERIAL = 40
MAX_KEYWORDS_LEN = 80
FULL_REFRESH_AFTER = timedelta(hours=24)
DUE_DAYS_THRESHOLD = 20
OVERDUE_CUTOFF = date(2025, 12, 31)


def _label(code: Optional[str]) -> str:
    if not code:
        return '—'
    return STATUS_LABELS.get(code, str(code).replace('_', ' '))


def _date_str(value) -> Optional[str]:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.date().isoformat()
    if isinstance(value, date):
        return value.isoformat()
    return str(value)[:10]


def _to_date(value) -> Optional[date]:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    try:
        y, m, d = str(value)[:10].split('-')
        return date(int(y), int(m), int(d))
    except Exception:
        return None


def _iso(value) -> Optional[str]:
    if value is None:
        return None
    if isinstance(value, datetime):
        if timezone.is_naive(value):
            value = timezone.make_aware(value, timezone.get_current_timezone())
        return value.isoformat()
    if isinstance(value, date):
        return datetime.combine(value, datetime.min.time()).isoformat()
    return str(value)


def _keywords(*parts: Optional[str]) -> str:
    text = ' '.join(filter(None, (str(p).strip() for p in parts if p)))
    if len(text) > MAX_KEYWORDS_LEN:
        return text[:MAX_KEYWORDS_LEN].rstrip()
    return text


def _safe_int(val, default=0) -> int:
    try:
        return int(val)
    except (TypeError, ValueError):
        return default


def _item(
    type_key: str,
    entity_id: int,
    type_label: str,
    title: str,
    status: str,
    start_date=None,
    end_date=None,
    keywords: str = '',
    updated_at=None,
    task_id: Optional[int] = None,
    tab: Optional[str] = None,
    category_id: Optional[int] = None,
    zone_id: Optional[int] = None,
    search: Optional[str] = None,
    building_id: Optional[int] = None,
    so_thu_tu_dot: Optional[int] = None,
    user_id: Optional[int] = None,
    project_id: Optional[int] = None,
    id_suffix: Optional[str] = None,
    progress: Optional[int] = None,
) -> dict[str, Any]:
    row_id = f'{type_key}:{entity_id}'
    if id_suffix:
        row_id = f'{row_id}:{id_suffix}'
    row = {
        'id': row_id,
        'entity_id': entity_id,
        'type': type_label,
        'title': (title or '').strip() or f'#{entity_id}',
        'start_date': _date_str(start_date),
        'end_date': _date_str(end_date),
        'status': status or '',
        'status_label': _label(status),
        'keywords': keywords or '',
        'updated_at': _iso(updated_at),
    }
    if task_id is not None:
        row['task_id'] = task_id
    if tab:
        row['tab'] = tab
    if category_id is not None:
        row['category_id'] = category_id
    if zone_id is not None:
        row['zone_id'] = zone_id
    if search:
        row['search'] = search
    if building_id is not None:
        row['building_id'] = building_id
    if so_thu_tu_dot is not None:
        row['so_thu_tu_dot'] = so_thu_tu_dot
    if user_id is not None:
        row['user_id'] = user_id
    if project_id is not None:
        row['project_id'] = project_id
    if progress is not None:
        try:
            row['progress'] = max(0, min(100, int(progress)))
        except (TypeError, ValueError):
            pass
    return row


def _parse_since(since: Optional[str]) -> Optional[datetime]:
    if not since:
        return None
    dt = parse_datetime(since)
    if dt is None:
        try:
            dt = datetime.fromisoformat(since.replace('Z', '+00:00'))
        except (TypeError, ValueError):
            return None
    if timezone.is_naive(dt):
        dt = timezone.make_aware(dt, timezone.get_current_timezone())
    return dt


def _filter_updated(qs, since: Optional[datetime], field: str = 'updated_at'):
    if since is None:
        return qs
    return qs.filter(**{f'{field}__gt': since})


def _find_personnel_task_id(building_id, system_type_id, so_thu_tu_dot) -> Optional[int]:
    if not building_id or so_thu_tu_dot is None:
        return None
    qs = PersonnelTask.objects.filter(
        building_id=building_id,
        work_type='maintenance',
        so_thu_tu_dot=so_thu_tu_dot,
    )
    if system_type_id:
        qs = qs.filter(system_type_id=system_type_id)
    # Prefer active/in_progress, then any
    task = (
        qs.filter(status__in=['active', 'in_progress'])
        .order_by('-updated_at')
        .values_list('id', flat=True)
        .first()
    )
    if task:
        return task
    return qs.order_by('-updated_at').values_list('id', flat=True).first()


def _collect_projects(user, since: Optional[datetime]) -> list[dict]:
    qs = filter_projects_queryset_for_user(Project.objects.all(), user)
    qs = _filter_updated(qs, since).order_by('-updated_at')[:MAX_PER_TYPE]
    rows = []
    for p in qs.only(
        'id', 'code', 'name', 'status', 'start_date', 'planned_end_date', 'updated_at',
        'overall_progress', 'building_name', 'address', 'contact_person', 'contact_phone',
    ):
        rows.append(_item(
            'project', p.id, TYPE_PROJECT,
            f'{p.code} — {p.name}' if p.code and p.name else (p.code or p.name),
            p.status,
            start_date=p.start_date,
            end_date=p.planned_end_date,
            keywords=_keywords(p.code, p.name, p.building_name, p.address, p.contact_person, p.contact_phone),
            updated_at=p.updated_at,
            search=p.code or '',
            progress=getattr(p, 'overall_progress', None),
        ))
    return rows


def _collect_construction(user, since: Optional[datetime]) -> list[dict]:
    qs = filter_construction_works_queryset_for_user(ConstructionWork.objects.all(), user)
    qs = _filter_updated(qs, since).order_by('-updated_at')[:MAX_PER_TYPE]
    rows = []
    for w in qs.only(
        'id', 'name', 'building_name', 'system', 'address', 'contact_person', 'contact_phone',
        'status', 'start_date', 'end_date', 'updated_at',
    ):
        code = (w.name or '').strip()
        place = (w.building_name or '').strip()
        title = f'{code} — {place}' if code and place else (code or place or f'#{w.id}')
        rows.append(_item(
            'construction', w.id, TYPE_CONSTRUCTION, title, w.status,
            start_date=w.start_date,
            end_date=w.end_date,
            keywords=_keywords(w.building_name, w.system, w.name, w.address, w.contact_person, w.contact_phone),
            updated_at=w.updated_at,
            search=w.name or '',
        ))
    return rows


def _collect_maintenance_tasks(user, since: Optional[datetime]) -> list[dict]:
    """Công việc bảo trì (PersonnelTask) — deep-link mở drawer chi tiết."""
    qs = PersonnelTask.objects.filter(work_type='maintenance').select_related(
        'building', 'system_type',
    )
    qs = _filter_updated(qs, since)
    qs = qs.annotate(
        _prio=Case(
            When(status='in_progress', then=Value(0)),
            When(status='active', then=Value(1)),
            default=Value(2),
            output_field=IntegerField(),
        )
    ).order_by('_prio', '-updated_at')[:MAX_PER_TYPE]

    rows = []
    for task in qs:
        building = getattr(task.building, 'name', None)
        system = getattr(task.system_type, 'name', None) if task.system_type_id else None
        dot = task.so_thu_tu_dot
        title_parts = []
        if dot:
            title_parts.append(f'Đợt {dot}')
        if building:
            title_parts.append(building)
        if system:
            title_parts.append(system)
        title = ' — '.join(title_parts) if title_parts else (task.description or f'Bảo trì #{task.id}')
        rows.append(_item(
            'maintenance', task.id, TYPE_MAINTENANCE, title, task.status,
            start_date=task.execution_date,
            end_date=task.end_date or task.execution_date,
            keywords=_keywords(building, system, task.description),
            updated_at=task.updated_at,
            task_id=task.id,
        ))
    return rows


def _collect_maintenance_due_overdue(user, since: Optional[datetime]) -> list[dict]:
    """
    Bảo trì tới hạn / quá hạn — cùng ngưỡng 20 ngày với dashboard.
    Full snapshot only (computed); delta mode skips to avoid heavy recompute.
    """
    if since is not None:
        return []

    today = date.today()
    # Chỉ lấy đợt trong ~3 năm gần nhất — tránh quét toàn bộ lịch sử 5–10 năm khi sync index
    history_from = date(today.year - 3, 1, 1)
    items = list(
        MaintenancePlanItem.objects.select_related(
            'plan__schedule__building',
            'plan__schedule__system_type',
        ).filter(
            Q(plan__schedule__building__status='active')
            | Q(plan__schedule__building__isnull=True)
        ).filter(
            Q(ngay_du_kien__gte=history_from) | Q(ngay_du_kien__isnull=True)
        )
    )

    by_schedule: dict[str, list] = defaultdict(list)
    for item in items:
        schedule = getattr(item.plan, 'schedule', None)
        if not schedule:
            continue
        building = getattr(schedule, 'building', None)
        if building is not None and getattr(building, 'status', 'active') != 'active':
            continue
        sk = f'{schedule.id}-{schedule.building_id}-{schedule.system_type_id}'
        by_schedule[sk].append(item)

    due_rows: list[dict] = []
    overdue_rows: list[dict] = []

    for group in by_schedule.values():
        if not group:
            continue
        schedule = group[0].plan.schedule
        cycle_months = 3
        for it in group:
            cm = it.chu_ky_thang or getattr(schedule, 'cycle_months', None)
            if cm and int(cm) > 0:
                cycle_months = int(cm)
                break

        done_lst = []
        for it in group:
            if str(it.trang_thai).lower() != 'done':
                continue
            for field in ('ngay_thuc_hien', 'ngay_du_kien'):
                d = _to_date(getattr(it, field, None))
                if d:
                    done_lst.append((it, d))
                    break
        done_lst.sort(key=lambda r: r[1], reverse=True)
        last_done = done_lst[0] if done_lst else None

        positive_dots = [_safe_int(it.so_thu_tu_dot) for it in group if _safe_int(it.so_thu_tu_dot) > 0]
        max_contract_dot = max(positive_dots) if positive_dots else 0
        plan = group[0].plan
        end_date_hd = _to_date(getattr(plan, 'end_date', None))

        building_name = getattr(getattr(schedule, 'building', None), 'name', None)
        system_name = getattr(getattr(schedule, 'system_type', None), 'name', None)
        building_id = schedule.building_id
        system_type_id = schedule.system_type_id

        # --- Tới hạn ---
        if last_done:
            due_date = last_done[1] + relativedelta(months=cycle_months)
            dot_num = _safe_int(last_done[0].so_thu_tu_dot) + 1
            next_out = (
                (max_contract_dot > 0 and dot_num > max_contract_dot)
                or (end_date_hd and due_date > end_date_hd)
            )
            if not next_out:
                days_until = (due_date - today).days
                if 0 <= days_until <= DUE_DAYS_THRESHOLD:
                    task_id = _find_personnel_task_id(building_id, system_type_id, dot_num)
                    title = f'Đợt {dot_num}' + (f' — {building_name}' if building_name else '')
                    if system_name:
                        title += f' ({system_name})'
                    entity_key = task_id or last_done[0].id
                    due_rows.append(_item(
                        'maint_due', entity_key, TYPE_MAINTENANCE_DUE, title, 'due',
                        start_date=due_date,
                        end_date=due_date,
                        keywords=_keywords(building_name, system_name, f'còn {days_until} ngày'),
                        updated_at=last_done[0].updated_at,
                        task_id=task_id,
                        tab='due',
                    ))

        # --- Quá hạn ---
        overdue_due_date = None
        overdue_dot = 1
        overdue_rep = group[0]
        skip_overdue = False

        if last_done:
            overdue_due_date = last_done[1] + relativedelta(months=cycle_months)
            overdue_dot = _safe_int(last_done[0].so_thu_tu_dot) + 1
            next_item = next((it for it in group if _safe_int(it.so_thu_tu_dot) == overdue_dot), None)
            overdue_rep = next_item or last_done[0]
            if max_contract_dot > 0 and overdue_dot > max_contract_dot:
                skip_overdue = True
            elif end_date_hd and overdue_due_date > end_date_hd:
                skip_overdue = True
        else:
            past = []
            for it in group:
                if str(it.trang_thai).lower() == 'done':
                    continue
                d = _to_date(it.ngay_du_kien)
                if d and (d - today).days < 0:
                    past.append((it, d))
            past.sort(key=lambda r: r[1])
            if not past:
                skip_overdue = True
            else:
                overdue_rep, overdue_due_date = past[0]
                overdue_dot = _safe_int(overdue_rep.so_thu_tu_dot, 1) or 1

        if not skip_overdue and overdue_due_date:
            days_until = (overdue_due_date - today).days
            if days_until < 0:
                rep_status = str(getattr(overdue_rep, 'trang_thai', '')).lower()
                if overdue_due_date <= OVERDUE_CUTOFF and rep_status == 'done':
                    pass
                else:
                    days_over = abs(days_until)
                    task_id = _find_personnel_task_id(building_id, system_type_id, overdue_dot)
                    title = f'Đợt {overdue_dot}' + (f' — {building_name}' if building_name else '')
                    if system_name:
                        title += f' ({system_name})'
                    entity_key = task_id or overdue_rep.id
                    overdue_rows.append(_item(
                        'maint_overdue', entity_key, TYPE_MAINTENANCE_OVERDUE, title, 'overdue',
                        start_date=overdue_due_date,
                        end_date=overdue_due_date,
                        keywords=_keywords(building_name, system_name, f'quá {days_over} ngày'),
                        updated_at=getattr(overdue_rep, 'updated_at', None),
                        task_id=task_id,
                        tab='overdue',
                    ))

    due_rows = due_rows[:MAX_DUE_OVERDUE]
    overdue_rows = overdue_rows[:MAX_DUE_OVERDUE]
    return due_rows + overdue_rows


def _collect_incidents(user, since: Optional[datetime]) -> list[dict]:
    qs = Incident.objects.select_related('building', 'system_type')
    qs = _filter_updated(qs, since).order_by('-updated_at')[:MAX_PER_TYPE]
    rows = []
    incidents = list(qs)
    task_map: dict[int, int] = {}
    if incidents:
        for inc_id, task_id in (
            PersonnelTask.objects.filter(
                incident_id__in=[i.id for i in incidents],
                work_type='incident',
            )
            .order_by('incident_id', '-updated_at', '-id')
            .values_list('incident_id', 'id')
        ):
            if inc_id not in task_map:
                task_map[inc_id] = task_id
    for inc in incidents:
        building = getattr(inc.building, 'name', None)
        system = getattr(inc.system_type, 'name', None)
        code = (inc.title or '').strip()
        rows.append(_item(
            'incident', inc.id, TYPE_INCIDENT, code, inc.status,
            start_date=inc.reported_at,
            end_date=inc.resolved_at or inc.reported_at,
            keywords=_keywords(building, system, code),
            updated_at=inc.updated_at,
            search=code,
            task_id=task_map.get(inc.id),
        ))
    return rows


def _repair_code_from_desc(description: Optional[str]) -> str:
    if not description:
        return ''
    first = str(description).strip().split('\n')[0].strip()
    if not first:
        return ''
    m = re.match(r'^([A-Za-z][A-Za-z0-9_.\-/]{2,})', first)
    return m.group(1) if m else first[:48]


def _collect_repairs(user, since: Optional[datetime]) -> list[dict]:
    qs = Repair.objects.all()
    qs = _filter_updated(qs, since).order_by('-updated_at')[:MAX_PER_TYPE]
    rows = []
    for r in qs.only(
        'id', 'equipment_name', 'model', 'serial_number', 'building_name',
        'system_type_name', 'status', 'receive_date', 'expected_return_date',
        'actual_return_date', 'updated_at', 'description',
    ):
        code = _repair_code_from_desc(r.description)
        title = code or r.equipment_name or r.model or r.serial_number or f'Sửa chữa #{r.id}'
        rows.append(_item(
            'repair', r.id, TYPE_REPAIR, title, r.status,
            start_date=r.receive_date,
            end_date=r.expected_return_date or r.actual_return_date,
            keywords=_keywords(r.building_name, r.system_type_name, code, r.equipment_name),
            updated_at=r.updated_at,
            search=code or title,
        ))
    return rows


def _collect_employees(user, since: Optional[datetime]) -> list[dict]:
    """Quản lý nhân sự → Nhân viên."""
    qs = User.objects.all()
    qs = _filter_updated(qs, since)
    qs = qs.annotate(
        _prio=Case(
            When(is_terminated=True, then=Value(2)),
            When(status='active', then=Value(0)),
            default=Value(1),
            output_field=IntegerField(),
        )
    ).order_by('_prio', 'full_name')[:MAX_HR]

    rows = []
    for emp in qs.only(
        'id', 'full_name', 'username', 'employee_code', 'department', 'phone',
        'role', 'status', 'is_terminated', 'termination_date',
        'contract_start_date', 'contract_end_date', 'updated_at',
    ):
        status = 'terminated' if emp.is_terminated else (emp.status or 'active')
        rows.append(_item(
            'employee', emp.id, TYPE_EMPLOYEE, emp.full_name or emp.username, status,
            start_date=emp.contract_start_date,
            end_date=emp.termination_date if emp.is_terminated else emp.contract_end_date,
            keywords=_keywords(emp.employee_code, emp.username, emp.department, emp.phone, emp.role),
            updated_at=emp.updated_at,
        ))
    return rows


def _collect_leave_requests(user, since: Optional[datetime]) -> list[dict]:
    """Quản lý nhân sự → Nghỉ phép."""
    qs = LeaveRequest.objects.select_related('employee')
    qs = _filter_updated(qs, since)
    qs = qs.annotate(
        _prio=Case(
            When(status='PENDING', then=Value(0)),
            When(status='APPROVED', then=Value(1)),
            default=Value(2),
            output_field=IntegerField(),
        )
    ).order_by('_prio', '-updated_at')[:MAX_HR]

    rows = []
    for lr in qs:
        emp_name = getattr(lr.employee, 'full_name', None) or getattr(lr.employee, 'username', '')
        leave_label = dict(LeaveRequest.LeaveType.choices).get(lr.leave_type, lr.leave_type)
        title = f'{emp_name} — {leave_label}' if emp_name else leave_label
        rows.append(_item(
            'leave', lr.id, TYPE_LEAVE, title, lr.status,
            start_date=lr.start_date,
            end_date=lr.end_date,
            keywords=_keywords(emp_name, leave_label, lr.reason, getattr(lr.employee, 'employee_code', None)),
            updated_at=lr.updated_at,
        ))
    return rows


def _collect_work_schedule(user, since: Optional[datetime]) -> list[dict]:
    """
    Lịch công tác (/reports/employee):
    - Bảo trì ← PersonnelTask (work_type=maintenance)
    - Sự cố ← phiếu Incident (nguồn sự thật; task_id = incident.id)
    Một dòng / nhân viên (leader + assignee) để tìm theo tên NV.
    """
    rows: list[dict] = []

    # --- Bảo trì (PersonnelTask) ---
    qs = PersonnelTask.objects.filter(
        from_execution_plan=False,
        work_type='maintenance',
    ).exclude(
        status='pending',
    ).select_related('building', 'system_type', 'leader').prefetch_related('assignments__user')
    qs = _filter_updated(qs, since)
    qs = qs.annotate(
        _prio=Case(
            When(status='in_progress', then=Value(0)),
            When(status='active', then=Value(1)),
            default=Value(2),
            output_field=IntegerField(),
        )
    ).order_by('_prio', '-execution_date')[:MAX_SCHEDULE]

    for task in qs:
        building = getattr(task.building, 'name', None)
        parts = ['Bảo trì']
        if task.so_thu_tu_dot:
            parts.append(f'Đợt {task.so_thu_tu_dot}')
        if building:
            parts.append(building)
        base = ' — '.join(parts)

        people: list[tuple[int, str]] = []
        seen_uids: set[int] = set()
        if task.leader_id:
            lname = (getattr(task.leader, 'full_name', None) or '').strip()
            people.append((task.leader_id, lname or f'#{task.leader_id}'))
            seen_uids.add(task.leader_id)
        for a in task.assignments.all():
            uid = a.user_id
            if not uid or uid in seen_uids:
                continue
            uname = (getattr(a.user, 'full_name', None) or '').strip() or f'#{uid}'
            people.append((uid, uname))
            seen_uids.add(uid)
        if not people:
            rows.append(_item(
                'schedule', task.id, TYPE_SCHEDULE, base, task.status,
                start_date=task.execution_date,
                end_date=task.end_date or task.execution_date,
                keywords=_keywords(building, 'Bảo trì', task.description),
                updated_at=task.updated_at,
                task_id=task.id,
                tab='maintenance',
                id_suffix='maintenance',
            ))
            continue

        for uid, pname in people:
            title = f'{pname}: {base}' if pname else base
            rows.append(_item(
                'schedule', task.id, TYPE_SCHEDULE, title, task.status,
                start_date=task.execution_date,
                end_date=task.end_date or task.execution_date,
                keywords=_keywords(pname, building, 'Bảo trì', task.description),
                updated_at=task.updated_at,
                task_id=task.id,
                tab='maintenance',
                user_id=uid,
                id_suffix=f'maintenance-u{uid}',
            ))

    # --- Sự cố (Incident = nguồn sự thật lịch) ---
    inc_qs = Incident.objects.filter(
        execution_start__isnull=False,
    ).exclude(
        status__in=['pending', 'closed', 'cancelled'],
    ).select_related('building', 'system_type', 'leader')
    inc_qs = _filter_updated(inc_qs, since)
    inc_qs = inc_qs.annotate(
        _prio=Case(
            When(status='in_progress', then=Value(0)),
            When(status='open', then=Value(1)),
            default=Value(2),
            output_field=IntegerField(),
        )
    ).order_by('_prio', '-execution_start')[:MAX_SCHEDULE]

    incidents = list(inc_qs)
    name_ids: set[int] = set()
    for inc in incidents:
        if inc.leader_id:
            name_ids.add(inc.leader_id)
        for uid in (inc.assigned_user_ids or []):
            try:
                name_ids.add(int(uid))
            except (TypeError, ValueError):
                pass
    name_map = {
        u.id: ((u.full_name or u.username or '').strip() or f'#{u.id}')
        for u in User.objects.filter(id__in=name_ids).only('id', 'full_name', 'username')
    }

    for inc in incidents:
        building = getattr(inc.building, 'name', None)
        parts = ['Sự cố']
        if building:
            parts.append(building)
        if inc.title:
            parts.append(inc.title)
        base = ' — '.join(parts)

        people: list[tuple[int, str]] = []
        seen_uids: set[int] = set()
        if inc.leader_id:
            people.append((inc.leader_id, name_map.get(inc.leader_id) or f'#{inc.leader_id}'))
            seen_uids.add(inc.leader_id)
        for raw_uid in (inc.assigned_user_ids or []):
            try:
                uid = int(raw_uid)
            except (TypeError, ValueError):
                continue
            if uid in seen_uids:
                continue
            people.append((uid, name_map.get(uid) or f'#{uid}'))
            seen_uids.add(uid)

        if not people:
            rows.append(_item(
                'schedule', inc.id, TYPE_SCHEDULE, base, inc.status,
                start_date=inc.execution_start,
                end_date=inc.execution_end or inc.execution_start,
                keywords=_keywords(building, 'Sự cố', inc.title, inc.error_description),
                updated_at=inc.updated_at,
                task_id=inc.id,
                tab='incident',
                id_suffix='incident',
            ))
            continue

        for uid, pname in people:
            title = f'{pname}: {base}' if pname else base
            rows.append(_item(
                'schedule', inc.id, TYPE_SCHEDULE, title, inc.status,
                start_date=inc.execution_start,
                end_date=inc.execution_end or inc.execution_start,
                keywords=_keywords(pname, building, 'Sự cố', inc.title, inc.error_description),
                updated_at=inc.updated_at,
                task_id=inc.id,
                tab='incident',
                user_id=uid,
                id_suffix=f'incident-u{uid}',
            ))

    return rows


def _collect_maint_history(user, since: Optional[datetime]) -> list[dict]:
    """Lịch sử bảo trì — PersonnelTask (cùng nguồn với /maintenance/history/)."""
    qs = PersonnelTask.objects.filter(
        work_type='maintenance',
        from_execution_plan=False,
    ).select_related('building', 'system_type', 'leader')
    qs = _filter_updated(qs, since)
    # Ưu tiên đã hoàn thành / gần đây
    qs = qs.annotate(
        _prio=Case(
            When(status__in=['completed', 'done'], then=Value(0)),
            When(status='in_progress', then=Value(1)),
            default=Value(2),
            output_field=IntegerField(),
        )
    ).order_by('_prio', '-execution_date')[:MAX_HISTORY]

    rows = []
    for task in qs:
        building = getattr(task.building, 'name', None)
        system = getattr(task.system_type, 'name', None) if task.system_type_id else None
        leader = getattr(task.leader, 'full_name', None) if task.leader_id else None
        parts = []
        if task.so_thu_tu_dot:
            parts.append(f'Đợt {task.so_thu_tu_dot}')
        if building:
            parts.append(building)
        if system:
            parts.append(system)
        title = ' — '.join(parts) if parts else (task.description or f'Lịch sử #{task.id}')
        rows.append(_item(
            'maint_history', task.id, TYPE_MAINT_HISTORY, title, task.status,
            start_date=task.execution_date,
            end_date=task.end_date or task.execution_date,
            keywords=_keywords(building, system, leader, task.description),
            updated_at=task.updated_at,
            task_id=task.id,
            search=building or '',
            building_id=task.building_id,
            so_thu_tu_dot=task.so_thu_tu_dot,
        ))
    return rows


def _collect_maint_reports(user, since: Optional[datetime]) -> list[dict]:
    """Biên bản bảo trì — MaintenanceReport."""
    qs = MaintenanceReport.objects.select_related(
        'plan_item__plan__schedule__building',
        'plan_item__plan__schedule__system_type',
    )
    if since is not None:
        qs = qs.filter(uploaded_at__gt=since)
    qs = qs.order_by('-uploaded_at')[:MAX_REPORTS]

    rows = []
    for rep in qs:
        plan_item = rep.plan_item
        schedule = None
        try:
            schedule = plan_item.plan.schedule
        except Exception:
            schedule = None
        building = getattr(getattr(schedule, 'building', None), 'name', None)
        system = getattr(getattr(schedule, 'system_type', None), 'name', None)
        dot = getattr(plan_item, 'so_thu_tu_dot', None)
        title = rep.original_name or f'Biên bản #{rep.id}'
        if building:
            title = f'{title} — {building}'
        rows.append(_item(
            'maint_report', rep.id, TYPE_MAINT_REPORT, title, rep.file_type or 'pdf',
            start_date=rep.uploaded_at,
            end_date=rep.uploaded_at,
            keywords=_keywords(building, system, f'Đợt {dot}' if dot else None, rep.original_name),
            updated_at=rep.uploaded_at,
        ))
    return rows


def _building_parents(building: Building) -> tuple[Optional[int], Optional[int]]:
    """Return (category_id, zone_id) for a leaf building."""
    zone = building.parent
    if not zone:
        return None, None
    if zone.building_type == 'zone':
        category = zone.parent
        return (getattr(category, 'id', None), zone.id)
    if zone.building_type == 'category':
        return zone.id, None
    return None, None


def _collect_maint_buildings(user, since: Optional[datetime]) -> list[dict]:
    """Công trình bảo trì — Building leaf nodes."""
    qs = Building.objects.filter(building_type='building').select_related('parent', 'parent__parent')
    qs = _filter_updated(qs, since)
    qs = qs.annotate(
        _prio=Case(
            When(status='active', then=Value(0)),
            default=Value(1),
            output_field=IntegerField(),
        )
    ).order_by('_prio', 'name')[:MAX_BUILDINGS]

    rows = []
    for b in qs:
        category_id, zone_id = _building_parents(b)
        zone_name = getattr(b.parent, 'name', None) if b.parent_id else None
        cat_name = None
        if b.parent_id and getattr(b.parent, 'parent_id', None):
            cat_name = getattr(b.parent.parent, 'name', None)
        rows.append(_item(
            'maint_building', b.id, TYPE_MAINT_BUILDING, b.name, b.status or 'active',
            start_date=None,
            end_date=None,
            keywords=_keywords(b.code, b.address, b.region, b.responsible_user, zone_name, cat_name),
            updated_at=b.updated_at,
            category_id=category_id,
            zone_id=zone_id,
        ))
    return rows


def _collect_equipment(user, since: Optional[datetime]) -> list[dict]:
    """Thiết bị bảo trì."""
    qs = Equipment.objects.select_related('building', 'system_type')
    qs = _filter_updated(qs, since)
    qs = qs.annotate(
        _prio=Case(
            When(status='active', then=Value(0)),
            default=Value(1),
            output_field=IntegerField(),
        )
    ).order_by('_prio', '-updated_at')[:MAX_EQUIPMENT]
    rows = []
    for eq in qs:
        building = getattr(eq.building, 'name', None)
        system = getattr(eq.system_type, 'name', None)
        title = eq.name + (f' — {building}' if building else '')
        rows.append(_item(
            'equipment', eq.id, TYPE_EQUIPMENT, title, eq.status or 'active',
            keywords=_keywords(eq.model, eq.serial_number, building, system, eq.notes),
            updated_at=eq.updated_at,
        ))
    return rows


def _warranty_status(wp: WarrantyProject, today: date) -> str:
    if wp.end_date and wp.end_date < today:
        return 'warranty_expired'
    return 'warranty_active'


def _collect_warranty(user, since: Optional[datetime]) -> list[dict]:
    """Công trình bảo hành."""
    qs = WarrantyProject.objects.all()
    qs = _filter_updated(qs, since).order_by('-start_date')[:MAX_WARRANTY]
    today = date.today()
    rows = []
    for wp in qs:
        rows.append(_item(
            'warranty', wp.id, TYPE_WARRANTY, wp.name or wp.code,
            _warranty_status(wp, today),
            start_date=wp.start_date,
            end_date=wp.end_date,
            keywords=_keywords(wp.code, wp.address, wp.system, wp.content, wp.contact_person, wp.contact_phone),
            updated_at=wp.updated_at,
        ))
    return rows


def _collect_incident_tasks(user, since: Optional[datetime]) -> list[dict]:
    """Công việc sự cố — PersonnelTask work_type=incident."""
    qs = PersonnelTask.objects.filter(work_type='incident').select_related(
        'building', 'leader', 'incident',
    )
    qs = _filter_updated(qs, since)
    qs = qs.annotate(
        _prio=Case(
            When(status='in_progress', then=Value(0)),
            When(status='active', then=Value(1)),
            default=Value(2),
            output_field=IntegerField(),
        )
    ).order_by('_prio', '-updated_at')[:MAX_INCIDENT_TASK]
    rows = []
    for task in qs:
        building = getattr(task.building, 'name', None)
        leader = getattr(task.leader, 'full_name', None) if task.leader_id else None
        inc_title = getattr(task.incident, 'title', None) if task.incident_id else None
        title = inc_title or task.description or f'Sự cố — {building or task.id}'
        if building and inc_title:
            title = f'{inc_title} — {building}'
        rows.append(_item(
            'incident_task', task.id, TYPE_INCIDENT_TASK, title, task.status,
            start_date=task.execution_date,
            end_date=task.end_date or task.execution_date,
            keywords=_keywords(building, leader, task.description, inc_title),
            updated_at=task.updated_at,
            task_id=task.id,
        ))
    return rows


def _collect_materials(user, since: Optional[datetime]) -> list[dict]:
    """Quản lý vật tư — EquipmentAsset."""
    qs = EquipmentAsset.objects.select_related('category', 'current_building', 'current_holder')
    qs = _filter_updated(qs, since)
    qs = qs.annotate(
        _prio=Case(
            When(status='active', then=Value(0)),
            default=Value(1),
            output_field=IntegerField(),
        )
    ).order_by('_prio', '-updated_at')[:MAX_MATERIAL]
    rows = []
    for asset in qs:
        cat = getattr(asset.category, 'name', None)
        building = getattr(asset.current_building, 'name', None) if asset.current_building_id else None
        holder = getattr(asset.current_holder, 'full_name', None) if asset.current_holder_id else None
        status = asset.lifecycle_status or asset.status or 'active'
        title = asset.name or asset.asset_code
        if asset.asset_code and asset.name:
            title = f'{asset.asset_code} — {asset.name}'
        rows.append(_item(
            'material', asset.id, TYPE_MATERIAL, title, status,
            start_date=asset.purchase_date,
            end_date=asset.warranty_expiry,
            keywords=_keywords(asset.asset_code, asset.model, asset.serial_number, cat, building, holder),
            updated_at=asset.updated_at,
        ))
    return rows


def build_search_index(user, since_raw: Optional[str] = None) -> dict[str, Any]:
    """Return full or delta search-index payload for the authenticated user."""
    now = timezone.now()
    since = _parse_since(since_raw)

    mode = 'full'
    if since is not None:
        age = now - since
        if age <= FULL_REFRESH_AFTER:
            mode = 'delta'
        else:
            since = None
            mode = 'full'

    delta_since = since if mode == 'delta' else None

    upserts: list[dict] = []
    # FAB chỉ index 6 loại: mã SC / SC / DA / HM + lịch NV + lịch sử BT
    upserts.extend(_collect_projects(user, delta_since))
    upserts.extend(_collect_construction(user, delta_since))
    upserts.extend(_collect_incidents(user, delta_since))
    upserts.extend(_collect_repairs(user, delta_since))
    upserts.extend(_collect_work_schedule(user, delta_since))
    upserts.extend(_collect_maint_history(user, delta_since))

    return {
        'server_time': now.isoformat(),
        'mode': mode,
        'upserts': upserts,
        'deletes': [],
    }
