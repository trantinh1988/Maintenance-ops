"""Bối cảnh hiện trường của một việc trên Bảng công việc — CHỈ ĐỌC.

Người phụ trách ở công trình thường chỉ có quyền Bảng công việc, không có quyền Xem
module nguồn (Sự cố, Sửa chữa…), nên không gọi được API chi tiết của trang nguồn.
Service này đọc thẳng phiếu nguồn và trả phần thông tin cần ở hiện trường; người gọi
(view) phải kiểm `user_can_see_source` trước. Không ghi DB, không đồng bộ StaffTask.

- `list_extras(tasks)`: khu vực + mức độ (sự cố) cho thẻ việc, một lượt truy vấn / loại.
- `overview(source_type, source_id)`: các dòng thông tin phiếu + liên hệ khách (không lặp
  khoảng thời gian — chi tiết việc đã hiện «Thời gian phiếu»).
- `equipment(source_type, source_id)`: thiết bị của công trình + hệ thống (Bảo trì, Sự cố)
  hoặc thiết bị của phiếu (Sửa chữa). Không trả ghi chú thiết bị (có thể chứa thông tin
  đăng nhập) — tài khoản / mật khẩu thiết bị nằm riêng ở trang Tài khoản thiết bị.
- `previous(source_type, source_id, user)`: 3 lần làm gần nhất đã xong ở cùng công trình + hệ thống
  (Bảo trì, Sự cố, Sửa chữa), chỉ những việc người dùng được xem.
"""
from django.db.models import Count, Q, Sum
from django.utils import timezone

from app.models import (
    Building,
    ConstructionWork,
    Equipment,
    Incident,
    PersonnelTask,
    Project,
    Repair,
    StaffTask,
    SystemType,
    WorkPhoto,
)
from app.services.building_activity import repair_title

EQUIPMENT_LIMIT = 200

PRIORITY_LABELS = {
    'urgent': 'Khẩn cấp',
    'high': 'Cao',
    'medium': 'Trung bình',
    'low': 'Thấp',
}



def _dt(value):
    if not value:
        return None
    if hasattr(value, 'hour'):
        local = timezone.localtime(value) if timezone.is_aware(value) else value
        if local.hour == 0 and local.minute == 0:
            return local.strftime('%d/%m/%Y')
        return local.strftime('%d/%m/%Y %H:%M')
    return value.strftime('%d/%m/%Y')


def _fact(key, label, value):
    text = (str(value).strip() if value is not None else '')
    return {'key': key, 'label': label, 'value': text} if text else None


def _clean(rows):
    return [row for row in rows if row]


def _zone_by_name(names):
    """Tên công trình (nhập tay) → tên khu vực; khớp đúng tên, không phân biệt hoa thường."""
    wanted = {(name or '').strip().lower() for name in names if (name or '').strip()}
    if not wanted:
        return {}
    out = {}
    rows = Building.objects.filter(
        building_type='building', name__in=[n for n in names if n],
    ).values_list('name', 'parent__name')
    for name, zone in rows:
        key = (name or '').strip().lower()
        if key in wanted and zone and key not in out:
            out[key] = zone
    return out


def _building_by_name(name):
    name = (name or '').strip()
    if not name:
        return None
    return Building.objects.filter(building_type='building', name__iexact=name).select_related('parent').first()


# ---------------------------------------------------------------------------
# Thẻ việc
# ---------------------------------------------------------------------------

def list_extras(tasks):
    """{(source_type, source_id): {'zone_name', 'priority'}} cho danh sách việc."""
    grouped = {}
    for task in tasks:
        grouped.setdefault(task.source_type, set()).add(task.source_id)
    out = {}

    def put(kind, row_id, **values):
        out.setdefault((kind, row_id), {}).update({k: v for k, v in values.items() if v})

    ids = grouped.get(StaffTask.SOURCE_MAINTENANCE)
    if ids:
        for row_id, zone in PersonnelTask.objects.filter(pk__in=ids).values_list('id', 'building__parent__name'):
            put(StaffTask.SOURCE_MAINTENANCE, row_id, zone_name=zone)

    ids = grouped.get(StaffTask.SOURCE_INCIDENT)
    if ids:
        rows = Incident.objects.filter(pk__in=ids).values_list('id', 'building__parent__name', 'priority')
        for row_id, zone, priority in rows:
            put(StaffTask.SOURCE_INCIDENT, row_id, zone_name=zone, priority=priority)

    ids = grouped.get(StaffTask.SOURCE_PROJECT)
    if ids:
        for row_id, zone in Project.objects.filter(pk__in=ids).values_list('id', 'building__parent__name'):
            put(StaffTask.SOURCE_PROJECT, row_id, zone_name=zone)

    named = []
    ids = grouped.get(StaffTask.SOURCE_REPAIR)
    if ids:
        named += [(StaffTask.SOURCE_REPAIR, row_id, name)
                  for row_id, name in Repair.objects.filter(pk__in=ids).values_list('id', 'building_name')]
    ids = grouped.get(StaffTask.SOURCE_CONSTRUCTION)
    if ids:
        named += [(StaffTask.SOURCE_CONSTRUCTION, row_id, name)
                  for row_id, name in ConstructionWork.objects.filter(pk__in=ids).values_list('id', 'building_name')]
    if named:
        zones = _zone_by_name([name for _k, _i, name in named])
        for kind, row_id, name in named:
            put(kind, row_id, zone_name=zones.get((name or '').strip().lower()))
    return out


# ---------------------------------------------------------------------------
# Chi tiết: tổng quan phiếu
# ---------------------------------------------------------------------------

def _contact(name, phone):
    name = (name or '').strip()
    phone = (phone or '').strip()
    if not name and not phone:
        return None
    return {'name': name, 'phone': phone}


def _incident_overview(row):
    from app.services.incidents_repairs_kpi import incident_deadline

    deadline = incident_deadline(row)
    closed = row.status in ('resolved', 'closed')
    return {
        'code': row.title,
        'priority': row.priority,
        'zone_name': getattr(getattr(row.building, 'parent', None), 'name', None),
        'deadline': deadline.isoformat() if deadline else None,
        'contact': _contact(row.contact_person, row.contact_phone),
        'facts': _clean([
            _fact('priority', 'Mức độ', PRIORITY_LABELS.get(row.priority, row.priority)),
            _fact('reported', 'Báo lúc', _dt(row.reported_at)),
            _fact('deadline', 'Hạn xử lý', _dt(deadline)),
            _fact('address', 'Địa chỉ', row.address),
            _fact('error', 'Mô tả lỗi', row.error_description or row.description),
            _fact('cause', 'Nguyên nhân', row.root_cause),
            _fact('solution', 'Cách xử lý', row.solution if closed else None),
        ]),
    }


def _repair_equipment_text(row):
    name = getattr(row.equipment, 'name', None) or row.equipment_name
    parts = [name, row.model and f'Model {row.model}', row.serial_number and f'SN {row.serial_number}']
    return ' · '.join(part for part in parts if part)


def _repair_code_text(row):
    """Mã phiếu (services/repair_code.py) + tiêu đề khi khác mã."""
    from app.services.repair_code import code_for

    code = code_for(row)
    title = repair_title(row.description, '')
    if code and title and title.casefold() != code.casefold():
        return f'{code} · {title}'
    return code or title


def _repair_overview(row):
    building = _building_by_name(row.building_name)
    return {
        'code': _repair_code_text(row),
        'zone_name': getattr(getattr(building, 'parent', None), 'name', None),
        'contact': _contact('', row.phone),
        'facts': _clean([
            _fact('equipment', 'Thiết bị', _repair_equipment_text(row)),
            _fact('location', 'Nơi sửa', row.get_repair_location_display() if row.repair_location else None),
            _fact('received', 'Ngày nhận', _dt(row.created_at)),
            _fact('actual', 'Hoàn thành lúc', _dt(row.actual_return_date)),
            _fact('warranty', 'Bảo hành', row.get_warranty_status_display() if row.warranty_status else None),
            _fact('address', 'Địa chỉ', row.address),
            _fact('tech', 'Ghi chú kỹ thuật', row.technician_notes),
        ]),
    }


def _maintenance_overview(row):
    return {
        'code': '',
        'zone_name': getattr(getattr(row.building, 'parent', None), 'name', None),
        'contact': None,
        'facts': _clean([
            _fact('round', 'Đợt', row.so_thu_tu_dot),
            _fact('address', 'Địa chỉ', getattr(row.building, 'address', None)),
            _fact('proposal', 'Đề xuất', row.phuong_an_khac_phuc),
        ]),
    }


def _construction_overview(row):
    building = _building_by_name(row.building_name)
    return {
        'code': row.name,
        'zone_name': getattr(getattr(building, 'parent', None), 'name', None),
        'contact': _contact(row.contact_person, row.contact_phone),
        'facts': _clean([
            _fact('address', 'Địa chỉ', row.address),
            _fact('creator', 'Người tạo', getattr(row.created_by, 'full_name', None)),
        ]),
    }


def _project_overview(row):
    return {
        'code': row.code,
        'zone_name': getattr(getattr(row.building, 'parent', None), 'name', None),
        'contact': _contact(row.contact_person, row.contact_phone),
        'facts': _clean([
            _fact('status', 'Trạng thái dự án', row.get_status_display()),
            _fact('progress', 'Tiến độ', f'{row.overall_progress or 0}% thực tế · {row.planned_progress or 0}% kế hoạch'),
            _fact('address', 'Địa chỉ', row.address),
        ]),
    }


_OVERVIEW = {
    StaffTask.SOURCE_INCIDENT: (
        lambda pk: Incident.objects.select_related('building__parent', 'system_type').filter(pk=pk).first(),
        _incident_overview,
    ),
    StaffTask.SOURCE_REPAIR: (
        lambda pk: Repair.objects.select_related('equipment').filter(pk=pk).first(),
        _repair_overview,
    ),
    StaffTask.SOURCE_MAINTENANCE: (
        lambda pk: PersonnelTask.objects.select_related('building__parent', 'system_type').filter(pk=pk).first(),
        _maintenance_overview,
    ),
    StaffTask.SOURCE_CONSTRUCTION: (
        lambda pk: ConstructionWork.objects.select_related('created_by').filter(pk=pk).first(),
        _construction_overview,
    ),
    StaffTask.SOURCE_PROJECT: (
        lambda pk: Project.objects.select_related('building__parent').filter(pk=pk).first(),
        _project_overview,
    ),
}


def overview(source_type, source_id):
    """Thông tin phiếu cho khu «Tổng quan phiếu»; None = phiếu không còn."""
    spec = _OVERVIEW.get(source_type)
    if not spec:
        return None
    loader, build = spec
    row = loader(source_id)
    if row is None:
        return None
    data = build(row)
    data['equipment_available'] = source_type in EQUIPMENT_KINDS
    return data


# ---------------------------------------------------------------------------
# Chi tiết: thiết bị
# ---------------------------------------------------------------------------

EQUIPMENT_KINDS = {
    StaffTask.SOURCE_MAINTENANCE,
    StaffTask.SOURCE_INCIDENT,
    StaffTask.SOURCE_REPAIR,
}


def _equipment_row(item):
    spec = ' · '.join(part for part in [item.size, item.diameter] if part)
    return {
        'id': item.id,
        'name': item.name,
        'model': item.model or '',
        'serial_number': item.serial_number or '',
        'quantity': item.quantity,
        'spec': spec,
        'status': item.status or '',
    }


def _attach_photos(items):
    """Ảnh thiết bị (tối đa 5 / thiết bị) — ảnh tải qua GET /equipment/<id>/photos/<pid>/file/."""
    from app.services.equipment_photos import photos_map
    found = photos_map([item['id'] for item in items if item.get('id')])
    for item in items:
        item['photos'] = found.get(item.get('id'), [])


def equipment(source_type, source_id):
    """{'scope', 'building_name', 'system_name', 'items', 'total_rows', 'total_quantity', 'truncated'}."""
    empty = {'scope': None, 'items': [], 'total_rows': 0, 'total_quantity': 0, 'truncated': False}
    if source_type == StaffTask.SOURCE_REPAIR:
        row = Repair.objects.select_related('equipment').filter(pk=source_id).first()
        if row is None:
            return None
        if row.equipment_id:
            item = _equipment_row(row.equipment)
            _attach_photos([item])
            return {**empty, 'scope': 'ticket', 'items': [item], 'total_rows': 1, 'total_quantity': item['quantity']}
        text = _repair_equipment_text(row)
        if not text:
            return empty
        return {**empty, 'scope': 'ticket', 'items': [{
            'id': None, 'name': row.equipment_name or text, 'model': row.model or '',
            'serial_number': row.serial_number or '', 'quantity': 1, 'spec': '', 'status': '',
        }], 'total_rows': 1, 'total_quantity': 1}

    if source_type == StaffTask.SOURCE_MAINTENANCE:
        row = PersonnelTask.objects.select_related('building', 'system_type').filter(pk=source_id).first()
    elif source_type == StaffTask.SOURCE_INCIDENT:
        row = Incident.objects.select_related('building', 'system_type').filter(pk=source_id).first()
    else:
        return empty
    if row is None:
        return None
    if not row.building_id or not row.system_type_id:
        return {**empty, 'scope': 'system', 'missing': 'system' if row.building_id else 'building'}
    qs = Equipment.objects.filter(
        building_id=row.building_id, system_type_id=row.system_type_id,
    ).order_by('name', 'model', 'id')
    rows = list(qs[:EQUIPMENT_LIMIT + 1])
    truncated = len(rows) > EQUIPMENT_LIMIT
    rows = rows[:EQUIPMENT_LIMIT]
    total_rows = qs.count() if truncated else len(rows)
    if truncated:
        total_quantity = qs.aggregate(total=Sum('quantity'))['total'] or 0
    else:
        total_quantity = sum(item.quantity or 0 for item in rows)
    items = [_equipment_row(item) for item in rows]
    _attach_photos(items)
    return {
        'scope': 'system',
        'building_id': row.building_id,
        'system_type_id': row.system_type_id,
        'building_name': row.building.name,
        'system_name': row.system_type.name,
        'items': items,
        'total_rows': total_rows,
        'total_quantity': total_quantity,
        'truncated': truncated,
    }


# ---------------------------------------------------------------------------
# Chi tiết: lần làm trước (cùng công trình + hệ thống)
# ---------------------------------------------------------------------------

PREVIOUS_KINDS = EQUIPMENT_KINDS
PREVIOUS_LIMIT = 3
PREVIOUS_CANDIDATES = 10
RESULT_LIMIT = 300
DONE = {
    StaffTask.SOURCE_INCIDENT: ('resolved', 'closed'),
    StaffTask.SOURCE_REPAIR: ('completed', 'returned'),
    StaffTask.SOURCE_MAINTENANCE: ('completed', 'done'),
}


def _clip(text, limit=RESULT_LIMIT):
    text = (text or '').strip()
    return text if len(text) <= limit else text[: limit - 1].rstrip() + '…'


def _place_of(source_type, source_id):
    """(công trình, hệ thống | None, tên hệ thống) của phiếu; None = phiếu không còn."""
    if source_type == StaffTask.SOURCE_REPAIR:
        row = Repair.objects.filter(pk=source_id).only('building_name', 'system_type_name').first()
        if row is None:
            return None
        name = (row.system_type_name or '').strip()
        system = SystemType.objects.filter(name__iexact=name).first() if name else None
        return _building_by_name(row.building_name), system, name
    model = PersonnelTask if source_type == StaffTask.SOURCE_MAINTENANCE else Incident
    row = model.objects.select_related('building', 'system_type').filter(pk=source_id).first()
    if row is None:
        return None
    return row.building, row.system_type, getattr(row.system_type, 'name', '') or ''


def _previous_rows(building, system, system_name, exclude):
    """Việc đã xong, mới nhất trước: [(kind, id, mốc thời gian, tiêu đề, người phụ trách, kết quả)]."""
    rows = []
    incidents = Incident.objects.filter(building=building, status__in=DONE[StaffTask.SOURCE_INCIDENT])
    maint = PersonnelTask.objects.filter(
        building=building, work_type='maintenance', status__in=DONE[StaffTask.SOURCE_MAINTENANCE],
    )
    if system is not None:
        incidents = incidents.filter(system_type=system)
        maint = maint.filter(system_type=system)
    for row in incidents.select_related('leader').order_by('-resolved_at', '-reported_at')[:PREVIOUS_CANDIDATES]:
        rows.append((
            StaffTask.SOURCE_INCIDENT, row.id, row.resolved_at or row.execution_end or row.reported_at,
            row.title, getattr(row.leader, 'full_name', ''),
            row.solution or row.root_cause or row.error_description,
        ))
    for row in maint.select_related('leader').order_by('-end_date', '-execution_date')[:PREVIOUS_CANDIDATES]:
        rows.append((
            StaffTask.SOURCE_MAINTENANCE, row.id, row.end_date or row.execution_date,
            f'Bảo trì đợt {row.so_thu_tu_dot}' if row.so_thu_tu_dot else 'Bảo trì',
            getattr(row.leader, 'full_name', ''), row.phuong_an_khac_phuc or row.description,
        ))
    repairs = Repair.objects.filter(
        building_name__iexact=building.name, status__in=DONE[StaffTask.SOURCE_REPAIR],
    )
    if system_name:
        repairs = repairs.filter(system_type_name__iexact=system_name)
    for row in repairs.select_related('leader').order_by('-actual_return_date', '-receive_date')[:PREVIOUS_CANDIDATES]:
        rows.append((
            StaffTask.SOURCE_REPAIR, row.id, row.actual_return_date or row.receive_date,
            repair_title(row.description), getattr(row.leader, 'full_name', ''),
            row.technical_report or row.technician_notes,
        ))
    rows = [row for row in rows if (row[0], row[1]) != exclude]
    rows.sort(key=lambda row: row[2].timestamp() if row[2] else 0, reverse=True)
    return rows


def _visible_keys(user, building, rows):
    """{(kind, id): 'source' | 'tasks'} — việc người dùng được xem.

    'source' = trong phạm vi trang nguồn (quyền Xem module + vai trò giới hạn, `scoped_querysets`)
    → mở được trang nguồn; 'tasks' = chỉ là việc của chính người đó trên Bảng công việc.
    Không thấy thì không trả, kể cả tóm tắt.
    """
    from app.services.building_activity import scoped_querysets
    from app.services.staff_task_service import executor_dates_for_user, task_subject_ids

    out = {}
    scoped = scoped_querysets(user, building)
    for kind in {row[0] for row in rows}:
        qs = scoped.get(kind)
        if qs is None:
            continue
        ids = [row[1] for row in rows if row[0] == kind]
        for row_id in qs.filter(pk__in=ids).values_list('pk', flat=True):
            out[(kind, row_id)] = 'source'
    pending = [(row[0], row[1]) for row in rows if (row[0], row[1]) not in out]
    if pending:
        mine = set(StaffTask.objects.filter(
            assignee_id__in=task_subject_ids(user),
            source_type__in={kind for kind, _ in pending},
            source_id__in={row_id for _, row_id in pending},
        ).values_list('source_type', 'source_id'))
        mine |= set(executor_dates_for_user(user))
        for key in pending:
            if key in mine:
                out[key] = 'tasks'
    return out


def previous(source_type, source_id, user):
    """3 lần làm gần nhất (đã xong) ở cùng công trình + hệ thống; None = phiếu không còn."""
    if source_type not in PREVIOUS_KINDS:
        return {'items': [], 'scope': None}
    place = _place_of(source_type, source_id)
    if place is None:
        return None
    building, system, system_name = place
    if building is None:
        return {'items': [], 'scope': None, 'missing': 'building'}
    rows = _previous_rows(building, system, system_name, (source_type, int(source_id)))
    visible = _visible_keys(user, building, rows) if rows else {}
    rows = [row for row in rows if (row[0], row[1]) in visible][:PREVIOUS_LIMIT]
    photo_counts = {}
    if rows:
        q = Q()
        for row in rows:
            q |= Q(source_type=row[0], source_id=row[1])
        counted = (
            WorkPhoto.objects.filter(q, deleted_at__isnull=True)
            .values('source_type', 'source_id').annotate(n=Count('id'))
        )
        photo_counts = {(item['source_type'], item['source_id']): item['n'] for item in counted}
    return {
        'scope': 'system' if (system is not None or system_name) else 'building',
        'building_name': building.name,
        'system_name': system_name,
        'items': [{
            'kind': kind,
            'id': row_id,
            'date': _dt(at),
            'title': title or '',
            'leader_name': leader or '',
            'result': _clip(result),
            'photo_count': photo_counts.get((kind, row_id), 0),
            'link': visible[(kind, row_id)],
        } for kind, row_id, at, title, leader, result in rows],
    }
