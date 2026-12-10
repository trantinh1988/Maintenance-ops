"""
Làm bù đợt nợ của hợp đồng bảo trì đã hết hạn (người dùng chốt 2026-12-05).

HĐ hết hạn mà còn đợt thuộc thời hạn HĐ chưa làm = công ty còn nợ khách đợt đó
(`maintenance_overview.schedule_debts`). Đợt nợ được theo dõi tới khi:
- **làm bù**: tạo việc trên Điều phối kèm `makeup_schedule_id` → dòng `MaintenanceMakeupRound` gắn việc
  với (HĐ, đợt). Việc làm sau ngày hết HĐ không thuộc kỳ HĐ nào theo ngày, nên `from_schedules` và các
  hàm chọn HĐ cho việc (`views._resolve_maintenance_schedule_for_task(task=)`) đọc bảng này trước; việc
  làm bù không bao giờ bị tính cho HĐ gia hạn cùng số đợt;
- hoặc **được duyệt bỏ / gộp** (`services/round_waivers.py`; HĐ đã gia hạn: «gộp» = gộp vào đợt 1 HĐ mới).

Bảng riêng, mọi đọc qua `table_ready()` (worker chạy code mới trước khi migrate không lỗi). Khóa ngoại
không ràng buộc DB: dòng của việc đã xóa bị bỏ qua khi đọc, dọn ở `forget_task` (signal post_delete).
"""
from __future__ import annotations

import logging
from datetime import date

logger = logging.getLogger(__name__)

_READY = False


class MakeupError(Exception):
    pass


def table_ready() -> bool:
    global _READY
    if _READY:
        return True
    from django.db import connection
    from app.models import MaintenanceMakeupRound

    try:
        _READY = MaintenanceMakeupRound._meta.db_table in connection.introspection.table_names()
    except Exception:
        logger.debug('makeup table check failed', exc_info=True)
        return False
    return _READY


def makeup_map() -> dict:
    """{task_id: (schedule_id, dot)} của mọi việc làm bù."""
    if not table_ready():
        return {}
    from app.models import MaintenanceMakeupRound

    try:
        return {
            r['task_id']: (r['schedule_id'], r['dot'])
            for r in MaintenanceMakeupRound.objects.values('task_id', 'schedule_id', 'dot')
        }
    except Exception:
        logger.debug('makeup map read failed', exc_info=True)
        return {}


def makeup_schedule_for(task):
    """HĐ mà việc này làm bù (None nếu không phải việc làm bù)."""
    task_id = getattr(task, 'pk', None) or getattr(task, 'id', None)
    if not task_id or not table_ready():
        return None
    from app.models import MaintenanceMakeupRound, MaintenanceSchedule

    try:
        row = MaintenanceMakeupRound.objects.filter(task_id=task_id).values('schedule_id').first()
        if not row:
            return None
        return MaintenanceSchedule.objects.filter(pk=row['schedule_id']).first()
    except Exception:
        logger.debug('makeup lookup failed', exc_info=True)
        return None


def _owed_dots(schedule, today):
    """Các đợt đang nợ của HĐ (cùng luật Tổng quan); None nếu HĐ chưa hết hạn."""
    from app.services.maintenance_overview import _d, debt_dots, load_batches

    items = [x for x in load_batches() if x.get('schedule_id') == schedule.id and int(x.get('so_thu_tu_dot') or 0) > 0]
    if not items:
        return None
    end_hd = _d(items[0].get('end_date_hd'))
    if not end_hd or end_hd >= today:
        return None
    return debt_dots(items, end_hd)


def check_makeup(schedule_id, building_id, system_type_id, dot, today=None) -> object:
    """Kiểm tra trước khi tạo việc làm bù; trả MaintenanceSchedule hoặc ném MakeupError."""
    from app.models import MaintenanceMakeupRound, MaintenanceSchedule

    today = today or date.today()
    if not table_ready():
        raise MakeupError('Máy chủ chưa cập nhật CSDL cho làm bù đợt — báo quản trị chạy migrate.')
    try:
        dot = int(dot)
    except (TypeError, ValueError):
        raise MakeupError('Chọn đợt cần làm bù.')
    schedule = MaintenanceSchedule.objects.filter(pk=schedule_id).first()
    if not schedule:
        raise MakeupError('Không tìm thấy hợp đồng của đợt cần làm bù.')
    if str(schedule.building_id) != str(building_id) or str(schedule.system_type_id) != str(system_type_id):
        raise MakeupError('Công trình / hệ thống của việc khác hợp đồng đợt cần làm bù.')
    owed = _owed_dots(schedule, today)
    if owed is None:
        raise MakeupError('Hợp đồng này chưa hết hạn — điều phối đợt như bình thường.')
    if dot not in owed:
        raise MakeupError(f'Đợt {dot} của hợp đồng này không còn nợ.')
    taken = MaintenanceMakeupRound.objects.filter(schedule_id=schedule.id, dot=dot).values_list('task_id', flat=True)
    from app.models import PersonnelTask

    if PersonnelTask.objects.filter(pk__in=list(taken)).exclude(status__in=('cancelled', 'deleted')).exists():
        raise MakeupError(f'Đợt {dot} đã có việc làm bù trên Điều phối.')
    return schedule


def link_makeup(task, schedule, dot, user=None):
    from app.models import MaintenanceMakeupRound

    MaintenanceMakeupRound.objects.update_or_create(
        task_id=task.pk,
        defaults={'schedule_id': schedule.pk, 'dot': int(dot),
                  'created_by': user if getattr(user, 'is_authenticated', False) else None},
    )
    _bump()


def forget_task(task_id):
    if not task_id or not table_ready():
        return
    from app.models import MaintenanceMakeupRound

    try:
        if MaintenanceMakeupRound.objects.filter(task_id=task_id).delete()[0]:
            _bump()
    except Exception:
        logger.debug('makeup cleanup failed', exc_info=True)


def _bump():
    try:
        from app.services.list_cache import bump_from_schedules_cache_version

        bump_from_schedules_cache_version()
    except Exception:
        logger.exception('bump from_schedules cache failed')
