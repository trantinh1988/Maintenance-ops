"""
% tiến độ Hạng mục nhỏ — bản đơn giản của % Công việc dự án (người dùng chốt 2026-12-09).

- Một số % cho cả hạng mục (không chia việc con, không trọng số). Người phụ trách nhập trên Bảng công việc
  (khối «Tiến độ» trong chi tiết việc Hạng mục nhỏ); trang Hạng mục nhỏ đọc lại số này.
- Ai nhập: người phụ trách hạng mục (`same_person_ids`), hoặc người Sửa được hạng mục (quyền Sửa
  `assignments_construction` + phạm vi `can_edit_construction_work`), hoặc người Sửa việc của người khác trên
  Bảng công việc (`user_manages_tasks`). Người thực hiện chỉ xem.
- Chỉ ghi cho HÔM NAY; hạng mục Hoàn thành / Đã hủy không đổi %. 0–100, tăng hoặc giảm.
- Mỗi ngày một dòng `ConstructionWorkProgress` (% đầu ngày → % cuối ngày); % hiện tại = dòng ngày mới nhất.
- % > 0 khi hạng mục «Chờ thực hiện» → chuyển «Đang làm» (như bấm Bắt đầu). 100% KHÔNG tự hoàn thành — vẫn qua
  hộp «Xác nhận hoàn thành» (mục 3.16) để giữ giờ xong / lưới / KPI; hạng mục Hoàn thành hiển thị 100%.
- Kế hoạch tới hôm nay = `calc_planned_progress(ngày bắt đầu, ngày kết thúc)` — cùng luật Dự án (G1):
  chậm > `BEHIND_POINTS` điểm so với kế hoạch = tô cam.
- Bảng riêng (không thêm cột vào `construction_works` mà worker đọc); mọi đọc qua `table_ready()`.
"""
from __future__ import annotations

from datetime import date
from typing import Dict, Iterable, List, Optional

from django.db import connection, transaction
from django.utils import timezone

from app.models import ConstructionWork, ConstructionWorkProgress

BEHIND_POINTS = 5
CLOSED_STATUSES = ('completed', 'cancelled')
HISTORY_LIMIT = 30

_TABLE_READY = False


class ProgressError(ValueError):
    pass


def table_ready() -> bool:
    global _TABLE_READY
    if _TABLE_READY:
        return True
    try:
        _TABLE_READY = 'construction_work_progress' in set(connection.introspection.table_names())
    except Exception:
        return False
    return _TABLE_READY


def _local_date(value) -> Optional[date]:
    if not value:
        return None
    if hasattr(value, 'hour'):
        try:
            return timezone.localtime(value).date() if timezone.is_aware(value) else value.date()
        except Exception:
            return value.date()
    return value


def planned_today(work: ConstructionWork, today: Optional[date] = None) -> Optional[int]:
    """% kế hoạch tới hôm nay theo ngày bắt đầu → kết thúc; thiếu ngày = None."""
    from app.services.project_planned_progress import calc_planned_progress

    start, end = _local_date(work.start_date), _local_date(work.end_date)
    if not start or not end:
        return None
    if end < start:
        end = start
    return calc_planned_progress(start, end, today or timezone.localdate())


def _user_name(user) -> str:
    if user is None:
        return ''
    return getattr(user, 'full_name', '') or getattr(user, 'username', '') or ''


def progress_map(work_ids: Iterable[int]) -> Dict[int, dict]:
    """% mới nhất của nhiều hạng mục — một truy vấn. Hạng mục chưa ai nhập không có trong kết quả."""
    ids = [int(i) for i in work_ids if i]
    if not ids or not table_ready():
        return {}
    out: Dict[int, dict] = {}
    rows = (
        ConstructionWorkProgress.objects.filter(work_id__in=ids)
        .select_related('updated_by')
        .order_by('work_id', '-work_date')
    )
    for row in rows:
        if row.work_id in out:
            continue
        out[row.work_id] = {
            'percent': int(row.progress_after or 0),
            'work_date': row.work_date.isoformat(),
            'updated_at': row.updated_at.isoformat() if row.updated_at else None,
            'updated_by_name': _user_name(row.updated_by),
        }
    return out


def summary(work: ConstructionWork, latest: Optional[dict] = None, *, today: Optional[date] = None) -> dict:
    """Số hiển thị: % (hoàn thành = 100), kế hoạch tới hôm nay, chậm bao nhiêu điểm."""
    latest = latest or {}
    status = work.status or ''
    if status == 'completed':
        percent = 100
    else:
        percent = latest.get('percent')
    planned = None if status in CLOSED_STATUSES else planned_today(work, today)
    behind = None
    if percent is not None and planned is not None and planned - percent > BEHIND_POINTS:
        behind = planned - percent
    return {
        'percent': percent,  # None = chưa ai cập nhật
        'planned': planned,
        'behind': behind,
        'updated_at': latest.get('updated_at'),
        'updated_by_name': latest.get('updated_by_name') or '',
        'work_date': latest.get('work_date'),
    }


def can_update(user, work: ConstructionWork) -> bool:
    from app.permissions import user_has_module_action
    from app.services.construction_work_access import can_edit_construction_work
    from app.services.people import same_person_ids
    from app.services.staff_task_service import user_manages_tasks

    if not user or not getattr(user, 'is_authenticated', False) or work is None:
        return False
    if work.leader_id and work.leader_id in same_person_ids(user):
        return True
    if user_has_module_action(user, 'assignments_construction', 'edit') and can_edit_construction_work(user, work):
        return True
    return bool(user_manages_tasks(user))


def history(work: ConstructionWork, limit: int = HISTORY_LIMIT) -> List[dict]:
    if not table_ready():
        return []
    rows = (
        ConstructionWorkProgress.objects.filter(work_id=work.id)
        .select_related('updated_by')
        .order_by('-work_date')[:limit]
    )
    return [
        {
            'work_date': r.work_date.isoformat(),
            'before': r.progress_before,
            'after': int(r.progress_after or 0),
            'updated_at': r.updated_at.isoformat() if r.updated_at else None,
            'updated_by_name': _user_name(r.updated_by),
        }
        for r in rows
    ]


def payload(user, work: ConstructionWork, *, today: Optional[date] = None) -> dict:
    today = today or timezone.localdate()
    latest = progress_map([work.id]).get(work.id)
    data = summary(work, latest, today=today)
    data.update({
        'work_id': work.id,
        'status': work.status,
        'can_update': can_update(user, work) and (work.status or '') not in CLOSED_STATUSES and table_ready(),
        'today': today.isoformat(),
        'history': history(work),
    })
    return data


def set_progress(user, work_id: int, value, *, work_date: Optional[date] = None,
                 today: Optional[date] = None) -> ConstructionWork:
    today = today or timezone.localdate()
    if not table_ready():
        raise ProgressError('Máy chủ chưa cập nhật CSDL cho % tiến độ — thử lại sau.')
    if work_date is not None and work_date != today:
        raise ProgressError('Chỉ cập nhật % cho hôm nay.')
    try:
        value = int(round(float(value)))
    except (TypeError, ValueError):
        raise ProgressError('% không hợp lệ.')
    if value < 0 or value > 100:
        raise ProgressError('% phải từ 0 đến 100.')
    with transaction.atomic():
        work = ConstructionWork.objects.select_for_update().filter(pk=work_id).first()
        if work is None:
            raise ProgressError('Không tìm thấy hạng mục.')
        if not can_update(user, work):
            raise PermissionError('Chỉ người phụ trách hoặc người có quyền Sửa hạng mục được cập nhật %.')
        if (work.status or '') in CLOSED_STATUSES:
            raise ProgressError('Hạng mục đã hoàn thành hoặc đã hủy — không đổi % được.')
        last = (
            ConstructionWorkProgress.objects.filter(work_id=work.id)
            .order_by('-work_date').first()
        )
        row = last if last is not None and last.work_date == today else None
        if row is None:
            before = int(last.progress_after or 0) if last is not None else 0
            if before == value and last is not None:
                return work
            ConstructionWorkProgress.objects.create(
                work=work, work_date=today, progress_before=before, progress_after=value,
                updated_by=user if getattr(user, 'pk', None) else None,
            )
        elif int(row.progress_after or 0) != value:
            row.progress_after = value
            row.updated_by = user if getattr(user, 'pk', None) else None
            row.save(update_fields=['progress_after', 'updated_by', 'updated_at'])
        if value > 0 and (work.status or '') == 'pending':
            work.status = 'in_progress'
            work.save(update_fields=['status', 'updated_at'])
            try:
                from app.services.staff_task_service import sync_source

                sync_source('construction', work.id)
            except Exception:
                pass
    return work
