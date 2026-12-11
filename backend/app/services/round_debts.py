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


# ---------------------------------------------------------------------------
# Nhận ra việc làm bù tạo KHÔNG qua «Làm bù» (2026-12-11)
# ---------------------------------------------------------------------------
# Trước khi có bảng làm bù, việc đợt N làm sau ngày hết HĐ cũ được gán theo ngày + số đợt → rơi vào
# HĐ gia hạn (đợt N của HĐ mới «Đang làm / Đã xong» dù còn nhiều tháng mới tới, HĐ cũ vẫn báo nợ).
# Việc được coi là làm bù đợt N của HĐ cũ A khi: A đã hết hạn trước ngày làm, đợt N thuộc thời hạn A,
# A chưa làm đợt N cũng như đợt nào sau N, chưa duyệt bỏ / gộp đợt N; và ngày làm sớm hơn khung chuẩn
# của đợt N − 1 ở HĐ đang hiệu lực ngày đó (tức không thể là đợt N của HĐ mới) hoặc không HĐ nào chứa
# ngày làm. Nhiều HĐ cũ hợp lệ → chọn HĐ hết hạn gần nhất.

def _contract_period(schedule):
    from app.models import MaintenancePlan
    from app.views import _resolve_contract_dates, _to_date

    plan = MaintenancePlan.objects.filter(schedule=schedule).first()
    start, end = _resolve_contract_dates(schedule, plan)
    return _to_date(start), _to_date(end), plan


def _window_start(start, cycle, dot):
    from dateutil.relativedelta import relativedelta

    if not start or not cycle or cycle <= 0 or dot <= 0:
        return None
    return start + relativedelta(months=cycle * (dot - 1))


def infer_makeup(task):
    """(HĐ cũ, đợt) mà việc này thực chất làm bù, hoặc None (xem khối chú thích trên)."""
    from app.models import MaintenancePlanItem, MaintenanceRoundWaiver, MaintenanceSchedule
    from app.views import _to_date

    if getattr(task, 'work_type', None) != 'maintenance' or not task.building_id or not task.system_type_id:
        return None
    try:
        dot = int(task.so_thu_tu_dot or 0)
    except (TypeError, ValueError):
        return None
    exec_d = _to_date(task.execution_date)
    if dot <= 0 or not exec_d:
        return None
    contracts = []
    for s in MaintenanceSchedule.objects.filter(
        building_id=task.building_id, system_type_id=task.system_type_id, status='active',
    ):
        start, end, plan = _contract_period(s)
        contracts.append((s, start, end, plan))
    live = [c for c in contracts if c[1] and c[1] <= exec_d and (not c[2] or c[2] >= exec_d)]
    for s, start, _end, _plan in live:
        # Ngày làm vẫn nằm trong khung đợt N (hoặc đợt ngay trước) của HĐ đang hiệu lực → đợt của HĐ đó
        prev_start = _window_start(start, s.cycle_months, dot - 1) if dot > 1 else start
        if prev_start and exec_d >= prev_start:
            return None
    candidates = []
    for s, start, end, plan in contracts:
        if not end or end >= exec_d or not plan:
            continue
        w = _window_start(start, s.cycle_months, dot)
        if not w or w > end:
            continue  # đợt N nằm ngoài thời hạn HĐ cũ
        items = MaintenancePlanItem.objects.filter(plan=plan, so_thu_tu_dot__gte=dot)
        if items.filter(trang_thai__in=('done', 'completed', 'in_progress')).exists():
            continue  # đợt N (hoặc đợt sau) của HĐ cũ đã có việc
        if MaintenanceRoundWaiver.objects.filter(schedule=s, dot=dot, status='approved').exists():
            continue
        candidates.append((end, s))
    if not candidates:
        return None
    candidates.sort(key=lambda c: c[0], reverse=True)
    return candidates[0][1], dot


def release_wrong_round(task):
    """
    Bỏ dấu vết việc làm bù trên đợt cùng số của HĐ đang hiệu lực (đồng bộ cũ đã ghi trạng thái + ngày
    của việc vào đó) — chỉ khi đợt đó không còn việc nào khác. Ngày đợt trả về khung chuẩn của HĐ.
    """
    from app.models import MaintenanceMakeupRound, MaintenancePlanItem, MaintenanceSchedule, PersonnelTask
    from app.views import _to_date

    exec_d = _to_date(task.execution_date)
    dot = int(task.so_thu_tu_dot or 0)
    linked = set(MaintenanceMakeupRound.objects.values_list('task_id', flat=True))
    for s in MaintenanceSchedule.objects.filter(
        building_id=task.building_id, system_type_id=task.system_type_id, status='active',
    ):
        start, end, plan = _contract_period(s)
        if not plan or not start or not exec_d or exec_d < start or (end and exec_d > end):
            continue
        others = PersonnelTask.objects.filter(
            building_id=task.building_id, system_type_id=task.system_type_id, work_type='maintenance',
            so_thu_tu_dot=dot, execution_date__gte=_aware(start),
        ).exclude(status__in=('cancelled', 'deleted', 'inactive')).exclude(pk__in=linked)
        if end:
            others = others.filter(execution_date__lt=_aware(end, next_day=True))
        if others.exists():
            continue
        anchor = _window_start(start, s.cycle_months, dot)
        MaintenancePlanItem.objects.filter(plan=plan, so_thu_tu_dot=dot).update(
            trang_thai='planned', ngay_thuc_hien=None, **({'ngay_du_kien': anchor} if anchor else {}),
        )


def _aware(day, next_day=False):
    """Mốc 00:00 giờ địa phương (không dùng __date — MySQL thiếu bảng múi giờ)."""
    from datetime import datetime, time, timedelta

    from django.utils import timezone

    if next_day:
        day = day + timedelta(days=1)
    return timezone.make_aware(datetime.combine(day, time.min))


def auto_link(task, user=None):
    """Tạo / sửa việc bảo trì không kèm `makeup_schedule_id`: tự gắn khi nhận ra là làm bù. Không ném lỗi."""
    if not table_ready() or getattr(task, 'work_type', None) != 'maintenance':
        return None
    try:
        from app.models import MaintenanceMakeupRound

        if MaintenanceMakeupRound.objects.filter(task_id=task.pk).exists():
            return None
        found = infer_makeup(task)
        if not found:
            return None
        schedule, dot = found
        link_makeup(task, schedule, dot, user)
        release_wrong_round(task)
        return schedule
    except Exception:
        logger.exception('auto makeup link failed for task %s', getattr(task, 'pk', None))
        return None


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
