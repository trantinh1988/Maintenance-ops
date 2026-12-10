"""Sửa ca + Tăng ca hôm nay ngay trên thẻ «Đội kỹ thuật hôm nay» (chủ app chốt 2026-12-10, phương án A).

- Bấm thanh việc của một dòng (một người, hoặc nhóm người cùng một việc — dòng gộp đổi cho cả nhóm) → hộp sửa:
  ca trên lưới phân công hôm nay (S / C / N / «Không làm giờ hành chính») + ô Tăng ca (giờ từ – đến).
  Kéo mép thanh trên máy tính = mở cùng hộp với giá trị đã quy đổi (trong giờ hành chính → ca, ngoài giờ → Tăng ca).
- Ca ghi vào đúng lưới của phiếu qua hàm `bulk_set_*_daily_staffing` (replace_range=False, giữ các ô khác của ngày,
  pool = pool cũ ∪ người mới) — nên hook Telegram, dashboard cache, `fit_shift` (ca phải nằm trong khung giờ của việc)
  chạy như khi lưu lưới trên trang nguồn. Tăng ca ghi qua `ot_plan.save_cells` (ô Tăng ca = phiếu OT nguồn A).
- Chỉ hôm nay; quyền = Sửa module của lưới (`ot_plan.can_edit_plan`) + dự án thì `can_edit_project`.
- «Phiếu» của việc trên thẻ: sự cố / sửa chữa / hạng mục nhỏ = chính phiếu; bảo trì = một PersonnelTask
  (việc gom nhiều hệ thống chọn phiếu); dự án = một Công việc (ProjectTask).
"""
from __future__ import annotations

from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError as DRFValidationError

from app.services.shift_day_weight import SHIFT_AM, SHIFT_FULL, SHIFT_PM

KINDS = ('maintenance', 'incident', 'repair', 'construction', 'project')
SHIFTS = (SHIFT_FULL, SHIFT_AM, SHIFT_PM)
MAX_RECORDS = 30


class EditError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.message = message
        self.status = status


def _error_text(exc) -> str:
    detail = getattr(exc, 'detail', None)
    if detail is None:
        messages = getattr(exc, 'messages', None)
        return '; '.join(str(m) for m in messages) if messages else str(exc)
    if isinstance(detail, dict):
        parts = []
        for value in detail.values():
            parts.extend(value if isinstance(value, list) else [value])
        return '; '.join(str(p) for p in parts) or 'Không lưu được.'
    if isinstance(detail, list):
        return '; '.join(str(p) for p in detail)
    return str(detail)


def resolve(kind, record_id):
    """→ {obj, owner (chủ lưới), ot: (source_type, source_id, project_task_id), title} hoặc EditError."""
    from app.models import ConstructionWork, Incident, PersonnelTask, ProjectTask, Repair
    from app.services.work_completion import _incident_task

    try:
        pk = int(record_id)
    except (TypeError, ValueError):
        raise EditError('Phiếu không hợp lệ.')
    if kind == 'maintenance':
        obj = PersonnelTask.objects.filter(pk=pk).first()
        if obj is None:
            raise EditError('Không tìm thấy phiếu.', 404)
        title = ' · '.join(x for x in (
            getattr(obj.system_type, 'name', None) if obj.system_type_id else None,
            f'Đợt {obj.so_thu_tu_dot}' if obj.so_thu_tu_dot else None,
        ) if x) or f'Phiếu #{pk}'
        return {'obj': obj, 'owner': obj, 'ot': ('maintenance', obj.pk, None), 'title': title}
    if kind == 'incident':
        obj = Incident.objects.filter(pk=pk).first()
        if obj is None:
            raise EditError('Không tìm thấy phiếu.', 404)
        return {'obj': obj, 'owner': _incident_task(obj), 'ot': ('incident', obj.pk, None), 'title': obj.title or f'#{pk}'}
    if kind == 'repair':
        obj = Repair.objects.filter(pk=pk).first()
        if obj is None:
            raise EditError('Không tìm thấy phiếu.', 404)
        from app.services.repair_code import codes_for

        title = codes_for([obj]).get(obj.pk) or (obj.description or '').split('\n')[0][:80] or f'#{pk}'
        return {'obj': obj, 'owner': obj, 'ot': ('repair', obj.pk, None), 'title': title}
    if kind == 'construction':
        obj = ConstructionWork.objects.filter(pk=pk).first()
        if obj is None:
            raise EditError('Không tìm thấy phiếu.', 404)
        return {'obj': obj, 'owner': obj, 'ot': ('construction', obj.pk, None), 'title': obj.name or f'#{pk}'}
    if kind == 'project':
        obj = ProjectTask.objects.select_related('project').filter(pk=pk).first()
        if obj is None:
            raise EditError('Không tìm thấy Công việc.', 404)
        return {'obj': obj, 'owner': obj, 'ot': ('project', obj.project_id, obj.pk), 'title': obj.name or f'#{pk}'}
    raise EditError('Loại việc không hợp lệ.')


def can_edit(user, kind, info) -> bool:
    from app.services import ot_plan

    source_type, source_id, _task = info['ot']
    if not ot_plan.can_edit_plan(user, source_type, source_id):
        return False
    if kind == 'project':
        from app.services.project_access import can_edit_project

        return can_edit_project(user, info['obj'].project)
    return True


def _grid_qs(kind, owner):
    from app.models import (
        ConstructionWorkDailyStaffing,
        PersonnelTaskDailyStaffing,
        ProjectTaskDailyStaffing,
        RepairDailyStaffing,
    )

    if owner is None:
        return None
    if kind in ('maintenance', 'incident'):
        return PersonnelTaskDailyStaffing.objects.filter(personnel_task_id=owner.pk)
    if kind == 'repair':
        return RepairDailyStaffing.objects.filter(repair_id=owner.pk)
    if kind == 'construction':
        return ConstructionWorkDailyStaffing.objects.filter(construction_work_id=owner.pk)
    return ProjectTaskDailyStaffing.objects.filter(task_id=owner.pk)


def _day_shifts(kind, owner, day) -> dict:
    qs = _grid_qs(kind, owner)
    if qs is None:
        return {}
    return {uid: (shift or SHIFT_FULL) for uid, shift in qs.filter(work_date=day).values_list('user_id', 'shift')}


def _ot_cells(info, day) -> dict:
    from app.services import ot_plan

    source_type, source_id, task_id = info['ot']
    out = {}
    for cell in ot_plan.cells_for(source_type, source_id, task_id, day, day):
        out[cell['user_id']] = {
            'start': cell.get('planned_start'), 'end': cell.get('planned_end'),
            'locked': bool(cell.get('locked')), 'from_ticket': bool(cell.get('from_ticket')),
        }
    return out


def state(user, kind, record_ids, day=None) -> dict:
    """Hộp sửa: các phiếu của việc + ca / ô Tăng ca hôm nay của từng người."""
    from app.services.overtime_settings import get_ot_settings
    from app.services import ot_plan

    if kind not in KINDS:
        raise EditError('Loại việc không hợp lệ.')
    day = day or timezone.localdate()
    ot_enabled = bool(get_ot_settings().enabled) and ot_plan.table_ready()
    records = []
    for rid in list(dict.fromkeys(record_ids))[:MAX_RECORDS]:
        info = resolve(kind, rid)
        records.append({
            'id': info['obj'].pk,
            'title': info['title'],
            'can_edit': can_edit(user, kind, info),
            'has_grid': info['owner'] is not None,
            'shifts': {str(k): v for k, v in _day_shifts(kind, info['owner'], day).items()},
            'ot': {str(k): v for k, v in (_ot_cells(info, day) if ot_enabled else {}).items()},
        })
    return {'date': day.isoformat(), 'today': timezone.localdate().isoformat(), 'ot_enabled': ot_enabled,
            'records': records}


def _write_shifts(kind, owner, user, day, wanted: dict) -> None:
    """wanted {user_id: shift | None} — None = bỏ khỏi lưới ngày đó."""
    current = _day_shifts(kind, owner, day)
    merged = dict(current)
    for uid, shift in wanted.items():
        if shift:
            merged[uid] = shift
        else:
            merged.pop(uid, None)
    if merged == current:
        return
    days = [{'work_date': day.isoformat(),
             'assignments': [{'user_id': uid, 'shift': shift} for uid, shift in merged.items()]}]
    # Pool (danh sách người làm của phiếu) = pool cũ ∪ mọi người đang có ô trên lưới ∪ người mới: hàm lưu lưới xóa
    # ô của người ra khỏi pool ở MỌI ngày — dữ liệu cũ có ô mà không có trong pool không được mất
    new_ids = {uid for uid, shift in wanted.items() if shift}
    new_ids |= set(_grid_qs(kind, owner).values_list('user_id', flat=True).distinct())
    new_ids |= {uid for uid in merged}
    actor = user if getattr(user, 'is_authenticated', False) else None
    if kind in ('maintenance', 'incident'):
        from app.models import UserBuildingAssignment
        from app.services.personnel_task_daily_staffing import bulk_set_task_daily_staffing

        pool = set(UserBuildingAssignment.objects.filter(personnel_task_id=owner.pk).values_list('user_id', flat=True))
        bulk_set_task_daily_staffing(owner, days=days, replace_range=False,
                                     personnel_ids=sorted(pool | new_ids), created_by=actor)
    elif kind == 'repair':
        from app.services.repair_daily_staffing import bulk_set_repair_daily_staffing

        assigned = {int(i) for i in (owner.assigned_to_ids or []) if str(i).isdigit()}
        bulk_set_repair_daily_staffing(owner, days=days, replace_range=False,
                                       assigned_ids=sorted(assigned | new_ids), created_by=actor)
    elif kind == 'construction':
        from app.services.construction_work_daily_staffing import bulk_set_work_daily_staffing

        pool = {int(i) for i in (owner.employee_ids or []) if str(i).isdigit()}
        bulk_set_work_daily_staffing(owner, days=days, replace_range=False,
                                     personnel_ids=sorted(pool | new_ids), created_by=actor)
    else:
        from app.models import ProjectTaskAssignment
        from app.services.project_task_daily_staffing import bulk_set_task_daily_staffing as bulk_set_project

        pool = set(ProjectTaskAssignment.objects.filter(task_id=owner.pk).values_list('user_id', flat=True))
        bulk_set_project(owner, days=days, replace_range=False,
                         personnel_ids=sorted(pool | new_ids), created_by=actor)


def apply(user, kind, record_id, people, day=None) -> dict:
    """people: [{user_id, shift?: 'full'|'am'|'pm'|None, ot?: {start, end} | None}] — khóa không gửi = giữ nguyên.

    → {state (sau khi lưu), adjusted: [{user_id, wanted, saved}]} — ca bị `fit_shift` chỉnh theo khung giờ của việc.
    """
    from app.services import ot_plan
    from app.services.overtime_settings import get_ot_settings
    from app.services import overtime_sessions as ot

    today = timezone.localdate()
    day = day or today
    if day != today:
        raise EditError('Chỉ sửa được lịch của hôm nay trên thẻ này — ngày khác sửa ở lưới phân công của phiếu.')
    if kind not in KINDS:
        raise EditError('Loại việc không hợp lệ.')
    info = resolve(kind, record_id)
    if not can_edit(user, kind, info):
        raise EditError('Cần quyền Sửa lưới phân công của việc này.', 403)

    shifts: dict = {}
    ot_changes = []
    for item in people or []:
        try:
            uid = int(item.get('user_id'))
        except (TypeError, ValueError, AttributeError):
            raise EditError('Nhân viên không hợp lệ.')
        if 'shift' in item:
            value = item.get('shift') or None
            if value is not None and value not in SHIFTS:
                raise EditError('Ca không hợp lệ.')
            shifts[uid] = value
        if 'ot' in item:
            value = item.get('ot')
            if value:
                if not value.get('start') or not value.get('end'):
                    raise EditError('Tăng ca cần đủ giờ bắt đầu và giờ xong.')
                ot_changes.append({'user_id': uid, 'work_date': day.isoformat(),
                                   'planned_start': value.get('start'), 'planned_end': value.get('end'),
                                   'note': (value.get('note') or '').strip()})
            else:
                ot_changes.append({'user_id': uid, 'work_date': day.isoformat(), 'remove': True})
    if not shifts and not ot_changes:
        raise EditError('Không có gì thay đổi.')
    if shifts and info['owner'] is None:
        raise EditError('Việc chưa có lưới phân công.')
    if ot_changes and not get_ot_settings().enabled:
        raise EditError('Ghi nhận OT chưa bật (Nhân sự → Cài đặt OT).')

    current_ot = _ot_cells(info, day) if ot_changes else {}
    try:
        with transaction.atomic():
            if shifts:
                _write_shifts(kind, info['owner'], user, day, shifts)
            if ot_changes:
                # Bỏ ô Tăng ca chưa có thì thôi (save_cells xóa ô không tồn tại vẫn đồng bộ lại phiếu)
                ot_changes = [c for c in ot_changes if not c.get('remove') or c['user_id'] in current_ot]
                if ot_changes:
                    source_type, source_id, task_id = info['ot']
                    ot_plan.save_cells(user, source_type=source_type, source_id=source_id,
                                       project_task_id=task_id, changes=ot_changes)
    except ot.OvertimeError as exc:
        raise EditError(exc.message)
    except (DRFValidationError, DjangoValidationError) as exc:
        # Hàm lưu lưới từ chối: ngày ngoài khung việc, người đã nghỉ việc…
        raise EditError(_error_text(exc))

    saved = _day_shifts(kind, info['owner'], day) if info['owner'] is not None else {}
    adjusted = [
        {'user_id': uid, 'wanted': want, 'saved': saved.get(uid)}
        for uid, want in shifts.items() if want and saved.get(uid) != want
    ]
    return {'state': state(user, kind, [info['obj'].pk], day), 'adjusted': adjusted}
