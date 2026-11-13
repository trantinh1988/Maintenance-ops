"""
Trùng lịch nhân sự của dự án và lịch còn lại của thành viên.

- `project_staffing_conflicts`: ngày một người được phân công trên dự án này nhưng cùng ngày
  (ca chồng nhau) đã có việc khác: Bảo trì / Sự cố (Điều phối), Sửa chữa, Hạng mục nhỏ,
  dự án khác. Hai ca Sáng / Chiều khác nhau không tính là trùng.
- `member_future_schedule` / `cut_member_future_schedule`: lịch theo ngày từ hôm nay của một
  người trên dự án — dùng khi xóa thành viên khỏi nhóm. Cắt lịch đi qua
  `bulk_set_task_daily_staffing` để vẫn có hook Telegram (báo rút khỏi lưới).
"""
from __future__ import annotations

from collections import defaultdict
from datetime import date
from typing import Optional

from app.services.staff_task_service import (
    CLOSED_CONSTRUCTION,
    CLOSED_MAINTENANCE,
    CLOSED_REPAIR,
)

CLOSED_PROJECT = ('accepted', 'closed', 'cancelled')
KIND_LABELS = {
    'maintenance': 'Bảo trì',
    'incident': 'Sự cố',
    'repair': 'Sửa chữa',
    'construction': 'Hạng mục nhỏ',
    'project': 'Dự án khác',
}


def shifts_overlap(a: str, b: str) -> bool:
    a = a or 'full'
    b = b or 'full'
    return a == 'full' or b == 'full' or a == b


def _other_jobs(user_ids, dates, exclude_project_id=None, exclude_construction_id=None,
                exclude_personnel_task_id=None, exclude_incident_id=None, exclude_repair_id=None):
    """{(user_id, date): [job, …]} các việc khác cùng ngày của những người này.

    exclude_*: bỏ chính phiếu đang sửa — việc Điều phối (PersonnelTask), sự cố (mọi PersonnelTask
    của sự cố đó), phiếu sửa chữa, hạng mục nhỏ, dự án.
    """
    from app.models import (
        ConstructionWorkDailyStaffing,
        PersonnelTaskDailyStaffing,
        ProjectTaskDailyStaffing,
        RepairDailyStaffing,
    )

    out = defaultdict(list)
    if not user_ids or not dates:
        return out
    base = {'user_id__in': user_ids, 'work_date__in': dates}

    personnel_rows = (
        PersonnelTaskDailyStaffing.objects.filter(**base)
        .exclude(personnel_task__status__in=CLOSED_MAINTENANCE)
    )
    if exclude_personnel_task_id:
        personnel_rows = personnel_rows.exclude(personnel_task_id=exclude_personnel_task_id)
    if exclude_incident_id:
        personnel_rows = personnel_rows.exclude(personnel_task__incident_id=exclude_incident_id)
    for r in (
        personnel_rows.values('user_id', 'work_date', 'shift', 'personnel_task_id',
                'personnel_task__work_type', 'personnel_task__building__name')
    ):
        kind = 'incident' if r['personnel_task__work_type'] == 'incident' else 'maintenance'
        out[(r['user_id'], r['work_date'])].append({
            'kind': kind,
            'id': r['personnel_task_id'],
            'title': r['personnel_task__building__name'] or KIND_LABELS[kind],
            'shift': r['shift'],
            'link': f"/assignments?id={r['personnel_task_id']}",
        })
    for r in (
        RepairDailyStaffing.objects.filter(**base)
        .exclude(repair__status__in=CLOSED_REPAIR)
        .exclude(repair_id=exclude_repair_id)
        .values('user_id', 'work_date', 'shift', 'repair_id', 'repair__building_name')
    ):
        out[(r['user_id'], r['work_date'])].append({
            'kind': 'repair',
            'id': r['repair_id'],
            'title': r['repair__building_name'] or f"Phiếu #{r['repair_id']}",
            'shift': r['shift'],
            'link': f"/repairs?id={r['repair_id']}",
        })
    for r in (
        ConstructionWorkDailyStaffing.objects.filter(**base)
        .exclude(construction_work__status__in=CLOSED_CONSTRUCTION)
        .exclude(construction_work_id=exclude_construction_id)
        .values('user_id', 'work_date', 'shift', 'construction_work_id',
                'construction_work__name', 'construction_work__building_name')
    ):
        out[(r['user_id'], r['work_date'])].append({
            'kind': 'construction',
            'id': r['construction_work_id'],
            'title': r['construction_work__building_name'] or r['construction_work__name'],
            'shift': r['shift'],
            'link': f"/assignments/construction?id={r['construction_work_id']}",
        })
    for r in (
        ProjectTaskDailyStaffing.objects.filter(**base)
        .exclude(task__project_id=exclude_project_id)
        .exclude(task__project__status__in=CLOSED_PROJECT)
        .values('user_id', 'work_date', 'shift', 'task__project_id',
                'task__project__code', 'task__name')
    ):
        out[(r['user_id'], r['work_date'])].append({
            'kind': 'project',
            'id': r['task__project_id'],
            'title': f"{r['task__project__code']} · {r['task__name']}",
            'shift': r['shift'],
            'link': f"/projects/{r['task__project_id']}?tab=staffing",
        })
    return out


def project_staffing_conflicts(project_id: int, *, date_from: Optional[date] = None,
                               date_to: Optional[date] = None) -> dict:
    """Trùng lịch từ `date_from` (mặc định hôm nay) — lịch đã qua không cần cảnh báo."""
    from app.models import ProjectTaskDailyStaffing

    date_from = date_from or date.today()
    rows_qs = ProjectTaskDailyStaffing.objects.filter(task__project_id=project_id, work_date__gte=date_from)
    if date_to:
        rows_qs = rows_qs.filter(work_date__lte=date_to)
    rows = list(rows_qs.values('user_id', 'user__full_name', 'work_date', 'shift', 'task_id', 'task__name'))
    if not rows:
        return {'from': date_from.isoformat(), 'conflicts': [], 'users': 0, 'days': 0}

    others = _other_jobs(
        sorted({r['user_id'] for r in rows}),
        sorted({r['work_date'] for r in rows}),
        project_id,
    )
    conflicts = []
    for r in rows:
        clashes = [
            {**job, 'kind_label': KIND_LABELS[job['kind']]}
            for job in others.get((r['user_id'], r['work_date']), [])
            if shifts_overlap(r['shift'], job['shift'])
        ]
        if not clashes:
            continue
        conflicts.append({
            'user_id': r['user_id'],
            'user_name': r['user__full_name'],
            'date': r['work_date'].isoformat(),
            'shift': r['shift'],
            'task_id': r['task_id'],
            'task_name': r['task__name'],
            'others': clashes,
        })
    conflicts.sort(key=lambda c: (c['date'], c['user_name'] or ''))
    return {
        'from': date_from.isoformat(),
        'conflicts': conflicts,
        'users': len({c['user_id'] for c in conflicts}),
        'days': len({(c['user_id'], c['date']) for c in conflicts}),
    }


def member_future_schedule(project_id: int, user_id: int, today: Optional[date] = None) -> dict:
    from app.models import ProjectTaskDailyStaffing

    today = today or date.today()
    rows = list(
        ProjectTaskDailyStaffing.objects.filter(
            task__project_id=project_id, user_id=user_id, work_date__gte=today,
        ).values('task_id', 'task__name', 'work_date')
    )
    return {
        'days': len({r['work_date'] for r in rows}),
        'last_date': max((r['work_date'] for r in rows), default=None),
        'tasks': sorted({r['task__name'] for r in rows}),
        'task_ids': sorted({r['task_id'] for r in rows}),
    }


def cut_member_future_schedule(project_id: int, user_id: int, *, actor=None,
                               today: Optional[date] = None) -> int:
    """Rút một người khỏi lưới phân công của dự án từ hôm nay. Trả số ngày-công việc đã rút."""
    from app.models import ProjectTask, ProjectTaskDailyStaffing
    from app.services.project_task_daily_staffing import bulk_set_task_daily_staffing

    today = today or date.today()
    removed = 0
    info = member_future_schedule(project_id, user_id, today)
    for task in ProjectTask.objects.filter(id__in=info['task_ids']):
        rows = ProjectTaskDailyStaffing.objects.filter(task=task, work_date__gte=today)
        by_date = defaultdict(list)
        for r in rows:
            by_date[r.work_date].append(r)
        days = []
        for work_date, day_rows in by_date.items():
            if not any(r.user_id == user_id for r in day_rows):
                continue
            removed += 1
            days.append({
                'work_date': work_date.isoformat(),
                'assignments': [
                    {'user_id': r.user_id, 'shift': r.shift} for r in day_rows if r.user_id != user_id
                ],
            })
        if days:
            bulk_set_task_daily_staffing(task, days=days, replace_range=False, created_by=actor)
    return removed


MAX_BUSY_USERS = 80
MAX_BUSY_DAYS = 120


def busy_for_users(user_ids, date_from: date, date_to: date, *, exclude_kind: Optional[str] = None,
                   exclude_id: Optional[int] = None) -> dict:
    """
    Việc khác của các nhân viên trong khoảng ngày — cho form đang soạn (chưa lưu).
    Trả {"user_id|YYYY-MM-DD": [job, …]}; job có `shift` để FE so ca đang chọn.
    exclude_kind/exclude_id: bỏ chính phiếu đang sửa — 'maintenance' (id việc Điều phối),
    'incident' (id sự cố), 'repair', 'construction', 'project'.
    """
    from datetime import timedelta

    user_ids = [int(u) for u in user_ids][:MAX_BUSY_USERS]
    if not user_ids or not date_from or not date_to or date_to < date_from:
        return {}
    date_to = min(date_to, date_from + timedelta(days=MAX_BUSY_DAYS))
    dates = []
    cur = date_from
    while cur <= date_to:
        dates.append(cur)
        cur += timedelta(days=1)
    jobs = _other_jobs(
        user_ids,
        dates,
        exclude_project_id=exclude_id if exclude_kind == 'project' else None,
        exclude_construction_id=exclude_id if exclude_kind == 'construction' else None,
        exclude_personnel_task_id=exclude_id if exclude_kind == 'maintenance' else None,
        exclude_incident_id=exclude_id if exclude_kind == 'incident' else None,
        exclude_repair_id=exclude_id if exclude_kind == 'repair' else None,
    )
    return {
        f'{uid}|{d.isoformat()}': [{**job, 'kind_label': KIND_LABELS[job['kind']]} for job in items]
        for (uid, d), items in jobs.items()
    }
