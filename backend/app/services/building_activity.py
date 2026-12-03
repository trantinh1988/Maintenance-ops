"""
Việc theo công trình (chỉ đọc) — dùng cho ô tìm nhanh (chip số đếm) và trang tổng hợp công trình
(`GET /api/buildings/<id>/activity/`).

Liên kết công trình:
  - Sự cố, Điều phối bảo trì: khóa ngoại `building`.
  - Dự án: khóa ngoại `building`, hoặc (không có khóa) `building_name` trùng tên công trình.
  - Sửa chữa, Hạng mục nhỏ: chỉ có `building_name` nhập tay → khớp **đúng tên** (không phân biệt hoa thường /
    dấu theo collation MySQL), không khớp gần đúng; tên gõ khác ("Co.opmart" / "Coopmart") sẽ không gom được.
Mỗi loại chỉ có khi người dùng có quyền Xem module đó, và lọc phạm vi như danh sách gốc
(vai trò giới hạn chỉ thấy việc mình phụ trách / được phân công).
"""
from __future__ import annotations

from datetime import date, datetime

from django.db.models import Q
from django.utils import timezone

from app.permissions import user_has_module_action

ACTIVE_MAINT_STATUSES = ('active', 'in_progress')
OPEN_CONSTRUCTION = ('pending', 'in_progress')
OPEN_PROJECT = ('planning', 'in_progress', 'pending_acceptance')

INCIDENT_STATUS = {
    'open': 'Mới báo', 'pending': 'Chờ thực hiện', 'in_progress': 'Đang xử lý',
    'transferred': 'Chờ thực hiện', 'resolved': 'Đã xử lý', 'closed': 'Đã đóng',
}
REPAIR_STATUS = {'received': 'Đã nhận', 'in_progress': 'Đang sửa', 'completed': 'Hoàn thành', 'returned': 'Đã trả'}
CONSTRUCTION_STATUS = {'pending': 'Chờ thực hiện', 'in_progress': 'Đang làm', 'completed': 'Hoàn thành', 'cancelled': 'Đã hủy'}
PROJECT_STATUS = {
    'planning': 'Lập kế hoạch', 'in_progress': 'Đang thực hiện', 'pending_acceptance': 'Chờ nghiệm thu',
    'accepted': 'Đã nghiệm thu', 'closed': 'Đã đóng', 'cancelled': 'Đã hủy',
}
MAINT_STATUS = {'active': 'Đang thực hiện', 'in_progress': 'Đang thực hiện', 'completed': 'Hoàn thành', 'done': 'Hoàn thành'}

KIND_MODULE = {
    'incident': 'incidents',
    'repair': 'repairs',
    'maintenance': 'assignments_maintenance',
    'construction': 'assignments_construction',
    'project': 'projects',
}
KIND_LABEL = {
    'incident': 'Sự cố',
    'repair': 'Sửa chữa',
    'maintenance': 'Bảo trì',
    'construction': 'Hạng mục nhỏ',
    'project': 'Dự án',
}


def allowed_kinds(user) -> list[str]:
    return [k for k, module in KIND_MODULE.items() if user_has_module_action(user, module, 'view')]


def repair_title(description: str | None, fallback: str = 'Sửa chữa') -> str:
    """Dòng tiêu đề của phiếu sửa chữa (khối đầu của mô tả — cùng luật FE `splitRepairDescription`)."""
    text = str(description or '').strip()
    if not text:
        return fallback
    first = text.split('\n\n', 1)[0].split('\n', 1)[0].strip()
    return first[:120] or fallback


def _attach_repair_codes(objs) -> None:
    """Gắn mã phiếu (services/repair_code.py) một truy vấn cho cả danh sách."""
    from app.services.repair_code import codes_for

    codes = codes_for(objs)
    for obj in objs:
        obj._repair_code = codes.get(obj.pk, '')


def _repair_heading(obj) -> str:
    title = repair_title(obj.description, obj.equipment_name or 'Sửa chữa')
    code = getattr(obj, '_repair_code', None)
    if code is None:
        from app.services.repair_code import code_for

        code = code_for(obj)
    if code and code.casefold() != title.casefold():
        return f'{code} · {title}'
    return code or title


def _iso(value) -> str | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        return timezone.localtime(value).isoformat(timespec='minutes') if timezone.is_aware(value) else value.isoformat(timespec='minutes')
    if isinstance(value, date):
        return value.isoformat()
    return str(value)


# ---------------------------------------------------------------------------
# Queryset theo công trình + phạm vi người dùng
# ---------------------------------------------------------------------------

def scoped_querysets(user, building) -> dict:
    """{kind: queryset} các việc của công trình mà người dùng được xem."""
    from app.models import ConstructionWork, Incident, PersonnelTask, Project, Repair
    from app.services.construction_work_access import filter_construction_works_queryset_for_user
    from app.services.project_access import filter_projects_queryset_for_user
    from app.services.technician_work_access import (
        filter_led_queryset,
        filter_personnel_tasks_for_user,
        filter_repairs_queryset_for_user,
    )

    name = (building.name or '').strip()
    kinds = allowed_kinds(user)
    out = {}
    if 'incident' in kinds:
        out['incident'] = filter_led_queryset(Incident.objects.filter(building=building), user, 'leader_id')
    def at_site(kind):  # phiếu gắn công trình (customer_sites.WorkSite) hoặc ghi đúng tên công trình
        try:
            from app.services.customer_sites import work_ids_at

            ids = work_ids_at([building.pk], kind)
        except Exception:  # noqa: BLE001 — bảng chưa migrate
            ids = []
        q = Q(pk__in=ids)
        if name:
            q |= Q(building_name__iexact=name)
        return q

    if 'repair' in kinds:
        out['repair'] = filter_repairs_queryset_for_user(Repair.objects.filter(at_site('repair')), user)
    if 'maintenance' in kinds:
        # Bỏ việc tạo từ «Kế hoạch thực hiện» đời cũ (from_execution_plan, còn `active` mãi) — cùng luật
        # trang Điều phối bảo trì / Lịch công tác (exclude_from_execution_plan); trước 2026-11-28 lọt vào «Đang mở»
        out['maintenance'] = filter_personnel_tasks_for_user(
            PersonnelTask.objects.filter(building=building, work_type='maintenance', from_execution_plan=False), user,
        )
    if 'construction' in kinds:
        out['construction'] = filter_construction_works_queryset_for_user(
            ConstructionWork.objects.filter(at_site('construction')), user,
        )
    if 'project' in kinds:
        q = Q(building=building)
        if name:
            q |= Q(building__isnull=True, building_name__iexact=name)
        out['project'] = filter_projects_queryset_for_user(Project.objects.filter(q), user)
    return out


def _open_q(kind):
    from app.services.incidents_repairs_kpi import incident_open_q, repair_open_q

    return {
        'incident': incident_open_q(),
        'repair': repair_open_q(),
        'maintenance': Q(status__in=ACTIVE_MAINT_STATUSES),
        'construction': Q(status__in=OPEN_CONSTRUCTION),
        'project': Q(status__in=OPEN_PROJECT),
    }[kind]


def open_counts(user, building) -> dict:
    """{kind: số việc đang mở} — chip trên kết quả tìm công trình."""
    return {kind: qs.filter(_open_q(kind)).count() for kind, qs in scoped_querysets(user, building).items()}


# ---------------------------------------------------------------------------
# Dòng việc (đang mở + dòng thời gian)
# ---------------------------------------------------------------------------

def _site(kind, obj) -> str:
    if kind in ('incident', 'maintenance'):
        return obj.building.name if obj.building_id else ''
    if kind == 'project':
        return obj.building_name or (obj.building.name if obj.building_id else '')
    return obj.building_name or ''


def _row(kind, obj) -> dict:
    """Một dòng việc dạng chung: kind, id, title, sub, site, building_id, status, status_label, path, date."""
    return {**_row_base(kind, obj), 'site': _site(kind, obj), 'building_id': getattr(obj, 'building_id', None)}


def _row_base(kind, obj) -> dict:
    if kind == 'incident':
        return {
            'kind': kind, 'id': obj.id, 'title': obj.title, 'sub': getattr(obj.system_type, 'name', '') if obj.system_type_id else '',
            'status': obj.status, 'status_label': INCIDENT_STATUS.get(obj.status, obj.status),
            'date': _iso(obj.reported_at), 'path': f'/incidents?id={obj.id}',
        }
    if kind == 'repair':
        return {
            'kind': kind, 'id': obj.id, 'title': _repair_heading(obj),
            'sub': ' · '.join(x for x in (obj.equipment_name, obj.model) if x),
            'status': obj.status, 'status_label': REPAIR_STATUS.get(obj.status, obj.status),
            'date': _iso(obj.receive_date), 'path': f'/repairs?id={obj.id}',
        }
    if kind == 'maintenance':
        system = obj.system_type.name if obj.system_type_id else ''
        dot = f'Đợt {obj.so_thu_tu_dot}' if obj.so_thu_tu_dot else ''
        return {
            'kind': kind, 'id': obj.id, 'title': ' · '.join(x for x in ('Bảo trì', dot, system) if x),
            'sub': (obj.description or '').strip()[:120],
            'status': obj.status, 'status_label': MAINT_STATUS.get(obj.status, obj.status),
            'date': _iso(obj.execution_date), 'path': f'/assignments/add?id={obj.id}',
        }
    if kind == 'construction':
        return {
            'kind': kind, 'id': obj.id, 'title': obj.name, 'sub': '',
            'status': obj.status, 'status_label': CONSTRUCTION_STATUS.get(obj.status, obj.status),
            'date': _iso(obj.start_date), 'path': f'/assignments/construction?id={obj.id}',
        }
    return {
        'kind': kind, 'id': obj.id, 'title': f'{obj.code} · {obj.name}', 'sub': '',
        'status': obj.status, 'status_label': PROJECT_STATUS.get(obj.status, obj.status),
        'date': _iso(obj.start_date), 'path': f'/projects/{obj.id}',
    }


def _select(kind, qs):
    if kind in ('incident', 'maintenance'):
        return qs.select_related('system_type', 'building')
    if kind == 'project':
        return qs.select_related('building')
    return qs


_DATE_FIELD = {
    'incident': 'reported_at',
    'repair': 'receive_date',
    'maintenance': 'execution_date',
    'construction': 'start_date',
    'project': 'start_date',
}

# Dòng thời gian = MỖI VIỆC MỘT DÒNG, bắt đầu → kết thúc (người dùng chốt 2026-12-03; trước đó mỗi sự kiện
# một dòng nên một việc hiện 2–3 lần). Theo loại việc: (trường bắt đầu, nhãn bắt đầu, các trường kết thúc thật,
# trường kết thúc dự kiến, trạng thái xong, trạng thái hủy).
_SPAN = {
    'incident': ('reported_at', 'Báo', ('resolved_at', 'closed_at'), 'execution_end', ('resolved', 'closed'), ()),
    'repair': ('receive_date', 'Bắt đầu', ('actual_return_date',), 'expected_return_date', ('completed', 'returned'), ()),
    'maintenance': ('execution_date', 'Bắt đầu', ('end_date',), 'end_date', ('completed', 'done'), ()),
    'construction': ('start_date', 'Bắt đầu', ('end_date',), 'end_date', ('completed',), ('cancelled',)),
    'project': ('start_date', 'Bắt đầu', ('acceptance_date', 'closed_date', 'actual_end_date'), 'planned_end_date',
                ('accepted', 'closed'), ('cancelled',)),
}
_END_LABEL = {'incident': 'Xử lý xong', 'project': 'Nghiệm thu'}


def _local_day(value):
    if value is None:
        return None
    if isinstance(value, datetime):
        return timezone.localtime(value).date() if timezone.is_aware(value) else value.date()
    return value


def job_span(kind, obj) -> dict:
    """Bắt đầu → kết thúc của một việc. end_state: done (kết thúc thật) · planned (dự kiến, chưa xong) ·
    open (chưa có ngày kết thúc) · cancelled. overdue = chưa xong mà đã qua ngày kết thúc dự kiến."""
    start_f, start_label, done_fs, plan_f, done_st, cancel_st = _SPAN[kind]
    start = getattr(obj, start_f, None)
    if obj.status in cancel_st:
        end, state = None, 'cancelled'
    elif obj.status in done_st:
        end = next((getattr(obj, f) for f in done_fs if getattr(obj, f, None)), None)
        state = 'done'
    else:
        end = getattr(obj, plan_f, None)
        state = 'planned' if end else 'open'
    overdue = False
    if state == 'planned':
        now = timezone.now() if isinstance(end, datetime) else timezone.localdate()
        overdue = end < now
    return {
        'start': _iso(start), 'start_label': start_label, 'start_day': _local_day(start),
        'end': _iso(end), 'end_day': _local_day(end), 'end_state': state,
        'end_label': _END_LABEL.get(kind, 'Xong') if state == 'done' else ('Dự kiến' if state == 'planned' else ''),
        'overdue': overdue,
    }


OPEN_LIMIT = 50
TIMELINE_LIMIT = 300


def building_activity(user, building, year: int | None = None) -> dict:
    """Đang mở (mọi thời điểm) + dòng thời gian trong năm (mới nhất trước) + số đếm theo loại."""
    year = year or timezone.localdate().year
    return {
        'building': {
            'id': building.id, 'name': building.name, 'code': building.code,
            'address': building.address or '', 'status': building.status,
        },
        **activity_from_querysets(scoped_querysets(user, building), year),
    }


def activity_from_querysets(qsets: dict, year: int) -> dict:
    """Dùng chung cho trang công trình và trang khách hàng: {year, kinds, counts, open, timeline}."""
    open_rows: dict[str, list] = {}
    counts: dict[str, dict] = {}
    events: list[dict] = []
    for kind, qs in qsets.items():
        qs = _select(kind, qs)
        open_qs = qs.filter(_open_q(kind)).order_by(f'-{_DATE_FIELD[kind]}')
        open_objs = list(open_qs[:OPEN_LIMIT])
        start_f, _, done_fs, plan_f, _, _ = _SPAN[kind]
        year_q = Q()
        for f in {start_f, plan_f, *done_fs}:
            year_q |= Q(**{f'{f}__year': year})
        year_objs = list(qs.filter(year_q).order_by(f'-{_DATE_FIELD[kind]}')[:TIMELINE_LIMIT])
        if kind == 'repair':
            _attach_repair_codes(open_objs + year_objs)
        open_rows[kind] = [_row(kind, o) for o in open_objs]
        n_year = 0
        for obj in year_objs:
            span = job_span(kind, obj)
            sd, ed = span.pop('start_day'), span.pop('end_day')
            day = sd if sd and sd.year == year else (ed if ed and ed.year == year else None)
            if day is None:
                continue
            n_year += 1
            events.append({**_row(kind, obj), **span, 'day': day.isoformat(), 'at': span['start'] or span['end']})
        counts[kind] = {'open': open_qs.count(), 'year': n_year}
    events.sort(key=lambda e: (e['day'], e['at'] or ''), reverse=True)
    return {
        'year': year,
        'kinds': [{'key': k, 'label': KIND_LABEL[k]} for k in qsets],
        'counts': counts,
        'open': open_rows,
        'timeline': events[:TIMELINE_LIMIT],
    }
