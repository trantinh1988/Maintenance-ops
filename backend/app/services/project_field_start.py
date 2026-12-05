"""
Công việc dự án «đã bắt đầu ở hiện trường» (người dùng chốt 2026-11-19).

Trạng thái Công việc lá do rollup suy từ % tiến độ (0% = Chưa bắt đầu), nên đội làm cả tuần mà người
phụ trách chưa nhập % thì Công việc vẫn «Chưa bắt đầu». Luật thêm: Công việc 0% (chưa quá hạn) được coi
là **Đang thực hiện** khi có một ngày ≤ hôm nay mà Công việc có người trên lưới VÀ dự án có dấu hiện trường
ngày đó — ảnh hiện trường (`WorkPhoto`, chưa xóa) hoặc «Đã làm hôm nay» (`WorkDailyNote.done_at`).
Không đổi % tiến độ (tiến độ vẫn do người phụ trách nhập).

- `field_started_task_ids` dùng trong rollup (`project_rollup._prepare_leaf_tasks`) để lần tính lại không
  trả về «Chưa bắt đầu».
- `mark_field_started` gọi từ signal khi có ảnh / «Đã làm hôm nay» của dự án → đổi ngay, không chờ rollup.

Nhật ký công trình (giai đoạn 2, 2026-12-05): ngày đã có dấu hiện trường **gắn đúng Công việc**
(`ProjectTaskLog` có ghi chú / Đã làm, ảnh có `ProjectTaskLogLink`) chỉ tính cho Công việc đó; luật cũ
(mọi Công việc có lịch ngày đó) chỉ còn cho ngày mà dấu hiện trường chưa gắn Công việc nào.
"""
from __future__ import annotations

from datetime import date
from typing import Iterable, Optional, Set

from django.utils import timezone

SOURCE_PROJECT = 'project'


def _field_days(project_id: int, as_of: date, days: Optional[Iterable[date]] = None) -> Set[date]:
    from app.models import WorkDailyNote, WorkPhoto

    notes = WorkDailyNote.objects.filter(
        source_type=SOURCE_PROJECT, source_id=project_id, done_at__isnull=False, work_date__lte=as_of,
    )
    photos = WorkPhoto.objects.filter(
        source_type=SOURCE_PROJECT, source_id=project_id, deleted_at__isnull=True, work_date__lte=as_of,
    )
    if days is not None:
        days = list(days)
        notes = notes.filter(work_date__in=days)
        photos = photos.filter(work_date__in=days)
    return set(notes.values_list('work_date', flat=True)) | set(photos.values_list('work_date', flat=True))


def _task_evidence(project_id: int, as_of: date, days: Optional[Iterable[date]] = None):
    """{(ngày, task_id)} có dấu hiện trường gắn đúng Công việc (nhật ký / ảnh có liên kết)."""
    from app.models import ProjectTaskLog, ProjectTaskLogLink
    from app.services.project_daily_log import tables_ready

    if not tables_ready():
        return set()
    logs = ProjectTaskLog.objects.filter(project_id=project_id, work_date__lte=as_of).exclude(
        done_at__isnull=True, body='',
    )
    links = ProjectTaskLogLink.objects.filter(
        photo__source_type=SOURCE_PROJECT, photo__source_id=project_id, photo__deleted_at__isnull=True,
        photo__work_date__lte=as_of,
    )
    if days is not None:
        days = list(days)
        logs = logs.filter(work_date__in=days)
        links = links.filter(photo__work_date__in=days)
    return set(logs.values_list('work_date', 'task_id')) | set(links.values_list('photo__work_date', 'task_id'))


def field_started_task_ids(project_id: int, task_ids: Iterable[int], as_of: date) -> Set[int]:
    """Công việc (trong `task_ids`) có ngày trên lưới trùng ngày có dấu hiện trường của dự án."""
    from app.models import ProjectTaskDailyStaffing

    ids = {int(t) for t in task_ids or []}
    if not ids or not project_id:
        return set()
    try:
        evidence = _task_evidence(project_id, as_of)
        own = {tid for _day, tid in evidence} & ids
        days = _field_days(project_id, as_of) - {day for day, _tid in evidence}
        if not days:
            return own
        return own | set(
            ProjectTaskDailyStaffing.objects.filter(task_id__in=ids, work_date__in=days)
            .values_list('task_id', flat=True)
            .distinct()
        )
    except Exception:
        # Không bao giờ làm hỏng rollup vì luật phụ này
        return set()


def mark_field_started(project_id: int, work_date: Optional[date]) -> int:
    """Có ảnh / «Đã làm hôm nay» của dự án ngày `work_date` → Công việc lá có lịch ngày đó, đang 0% và
    «Chưa bắt đầu», chuyển «Đang thực hiện»; việc cha «Chưa bắt đầu» của chúng cũng vậy. Trả số dòng đổi."""
    from app.models import ProjectTask, ProjectTaskDailyStaffing

    if not project_id or not work_date or work_date > timezone.localdate():
        return 0
    evidence = _task_evidence(project_id, work_date, [work_date])
    if evidence:
        staffed = {tid for _day, tid in evidence}
    else:
        if not _field_days(project_id, work_date, [work_date]):
            return 0
        staffed = set(
            ProjectTaskDailyStaffing.objects.filter(task__project_id=project_id, work_date=work_date)
            .values_list('task_id', flat=True)
        )
    if not staffed:
        return 0
    parent_ids = set(
        ProjectTask.objects.filter(project_id=project_id, parent_task__isnull=False)
        .values_list('parent_task_id', flat=True)
    )
    leaves = staffed - parent_ids
    changed = ProjectTask.objects.filter(
        id__in=leaves, status='pending', progress_percent__lte=0,
    ).update(status='in_progress', updated_at=timezone.now())
    if changed:
        # Việc cha (tối đa 2 cấp) đang «Chưa bắt đầu» → «Đang thực hiện»
        parents = set(
            ProjectTask.objects.filter(id__in=leaves).exclude(parent_task__isnull=True)
            .values_list('parent_task_id', flat=True)
        )
        for _ in range(2):
            if not parents:
                break
            ProjectTask.objects.filter(id__in=parents, status='pending').update(
                status='in_progress', updated_at=timezone.now(),
            )
            parents = set(
                ProjectTask.objects.filter(id__in=parents).exclude(parent_task__isnull=True)
                .values_list('parent_task_id', flat=True)
            )
    return changed
