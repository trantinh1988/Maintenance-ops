"""Daily staffing for PersonnelTask (Điều phối bảo trì / sự cố)."""
from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime
from typing import Dict, Iterable, List, Optional, Sequence

from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from app.models import PersonnelTask, PersonnelTaskDailyStaffing, User, UserBuildingAssignment
from app.services.shift_day_weight import (
    allowed_shifts_for_work_date,
    fit_rows_to_window,
    fit_shift,
    infer_shift_for_work_date,
    normalize_shift,
    to_local_datetime,
    weight_from_shift,
)


def _to_date(value) -> Optional[date]:
    if value is None:
        return None
    if isinstance(value, date) and not isinstance(value, datetime):
        return value
    if isinstance(value, datetime):
        if timezone.is_aware(value):
            return timezone.localtime(value).date()
        return value.date()
    if isinstance(value, str):
        raw = value.strip()
        if 'T' in raw:
            try:
                dt = datetime.fromisoformat(raw.replace('Z', '+00:00'))
                if timezone.is_aware(dt):
                    return timezone.localtime(dt).date()
                return dt.date()
            except ValueError:
                return date.fromisoformat(raw[:10])
        return date.fromisoformat(raw[:10])
    return None


def _task_start_date(task: PersonnelTask) -> Optional[date]:
    return _to_date(task.execution_date)


def _task_end_date(task: PersonnelTask) -> Optional[date]:
    end = _to_date(task.end_date)
    start = _task_start_date(task)
    if end is None:
        return start
    return end


def _empty_staffing_summary() -> dict:
    return {
        'staffing_mode': 'assignment_only',
        'min_headcount': None,
        'max_headcount': None,
        'total_person_days': 0,
        'by_date': {},
        'by_date_person_days': {},
    }


def _assigned_user_ids(task_id: int) -> set:
    return set(
        UserBuildingAssignment.objects.filter(personnel_task_id=task_id)
        .values_list('user_id', flat=True)
    )


def _filter_rows_to_assigned_pool(
    task_id: int,
    rows: Sequence[PersonnelTaskDailyStaffing],
    assigned_ids: Optional[set] = None,
    *,
    prune_orphans: bool = True,
) -> List[PersonnelTaskDailyStaffing]:
    assigned = assigned_ids if assigned_ids is not None else _assigned_user_ids(task_id)
    if not assigned:
        orphan_ids = {r.user_id for r in rows}
        if prune_orphans and orphan_ids:
            PersonnelTaskDailyStaffing.objects.filter(
                personnel_task_id=task_id,
                user_id__in=orphan_ids,
            ).delete()
        return []

    valid = [r for r in rows if r.user_id in assigned]
    orphan_ids = {r.user_id for r in rows if r.user_id not in assigned}
    if prune_orphans and orphan_ids:
        PersonnelTaskDailyStaffing.objects.filter(
            personnel_task_id=task_id,
            user_id__in=orphan_ids,
        ).delete()
    return valid


def compute_task_staffing_summary(
    task_id: int,
    rows: Optional[Sequence[PersonnelTaskDailyStaffing]] = None,
    *,
    task: Optional[PersonnelTask] = None,
) -> dict:
    if rows is None:
        rows = list(
            PersonnelTaskDailyStaffing.objects.filter(personnel_task_id=task_id).only(
                'work_date', 'user_id', 'shift'
            )
        )
    if not rows:
        return _empty_staffing_summary()

    by_date: Dict[str, set] = defaultdict(set)
    by_date_person_days: Dict[str, float] = defaultdict(float)
    total_person_days = 0.0
    for row in rows:
        day_key = row.work_date.isoformat()
        by_date[day_key].add(row.user_id)
        w = weight_from_shift(getattr(row, 'shift', None))
        by_date_person_days[day_key] += w
        total_person_days += w

    headcounts = {day: len(users) for day, users in by_date.items()}
    counts = list(headcounts.values())
    total_person_days = round(total_person_days, 2)

    return {
        'staffing_mode': 'daily',
        'min_headcount': min(counts),
        'max_headcount': max(counts),
        'total_person_days': total_person_days,
        'by_date': dict(sorted(headcounts.items())),
        'by_date_person_days': dict(sorted((k, round(v, 2)) for k, v in by_date_person_days.items())),
    }


def _is_work_date_within_task_window(task: PersonnelTask, work_date: date) -> bool:
    start = _task_start_date(task)
    end = _task_end_date(task)
    if start and work_date < start:
        return False
    if end and work_date > end:
        return False
    return True


def _validate_work_date_for_task(task: PersonnelTask, work_date: date) -> None:
    start = _task_start_date(task)
    end = _task_end_date(task)
    if start and work_date < start:
        raise ValidationError(
            {
                'work_date': (
                    f'Ngày {work_date.isoformat()} trước ngày bắt đầu '
                    f'({start.isoformat()}).'
                )
            }
        )
    if end and work_date > end:
        raise ValidationError(
            {
                'work_date': (
                    f'Ngày {work_date.isoformat()} sau ngày kết thúc '
                    f'({end.isoformat()}).'
                )
            }
        )


def _filter_rows_to_task_window(
    task: PersonnelTask,
    rows: Sequence[PersonnelTaskDailyStaffing],
    *,
    prune_out_of_window: bool = False,
) -> List[PersonnelTaskDailyStaffing]:
    valid_rows = [r for r in rows if _is_work_date_within_task_window(task, r.work_date)]
    if not prune_out_of_window:
        return valid_rows

    stale_dates = sorted(
        {r.work_date for r in rows if not _is_work_date_within_task_window(task, r.work_date)}
    )
    if stale_dates:
        PersonnelTaskDailyStaffing.objects.filter(
            personnel_task_id=task.id,
            work_date__in=stale_dates,
        ).delete()
    return valid_rows


def prune_task_daily_staffing_out_of_window(task: PersonnelTask) -> int:
    """Dọn lịch ngày cũ khi khoảng ngày task thay đổi."""
    from django.db import connection

    # Tránh lỗi khi migration chưa tạo bảng (vd. chạy 0132_backfill trước 0133).
    if 'personnel_task_daily_staffing' not in connection.introspection.table_names():
        return 0

    qs = PersonnelTaskDailyStaffing.objects.filter(personnel_task_id=task.id)
    start = _task_start_date(task)
    end = _task_end_date(task)
    if start and end:
        stale_qs = qs.filter(Q(work_date__lt=start) | Q(work_date__gt=end))
    elif start:
        stale_qs = qs.filter(work_date__lt=start)
    elif end:
        stale_qs = qs.filter(work_date__gt=end)
    else:
        return 0
    deleted, _ = stale_qs.delete()
    # Đổi giờ bắt đầu / kết thúc (kể cả server tự đặt) → ca ngày đầu / cuối về ca hợp lệ
    fit_rows_to_window(qs, *_shift_range(task))
    return int(deleted or 0)


def _serialize_day_rows(rows: Iterable[PersonnelTaskDailyStaffing]) -> List[dict]:
    by_date: Dict[str, List[PersonnelTaskDailyStaffing]] = defaultdict(list)
    for row in rows:
        by_date[row.work_date.isoformat()].append(row)

    days = []
    for work_date in sorted(by_date.keys()):
        day_rows = by_date[work_date]
        assignments = []
        users = []
        for r in day_rows:
            shift = normalize_shift(getattr(r, 'shift', None))
            name = (r.user.full_name or r.user.username) if r.user else ''
            assignments.append({
                'user_id': r.user_id,
                'shift': shift,
                'name': name,
            })
            users.append({
                'id': r.user_id,
                'name': name,
                'shift': shift,
            })
        user_ids = sorted({r.user_id for r in day_rows})
        person_days = round(sum(weight_from_shift(a['shift']) for a in assignments), 2)
        days.append({
            'work_date': work_date,
            'user_ids': user_ids,
            'assignments': assignments,
            'headcount': len(user_ids),
            'person_days': person_days,
            'users': users,
        })
    return days


def _parse_day_assignments(entry: dict, *, default_shift: str = 'full') -> List[tuple]:
    """(user_id, shift) của một ngày — tài khoản đăng nhập quy về hồ sơ nhân viên, bỏ trùng (services/people)."""
    from app.services.people import person_assignments
    return person_assignments(_parse_day_assignments_raw(entry, default_shift=default_shift))


def _parse_day_assignments_raw(entry: dict, *, default_shift: str = 'full') -> List[tuple]:
    """Trả về list (user_id, shift) từ entry days."""
    result: List[tuple] = []
    seen = set()

    raw_assignments = entry.get('assignments')
    if isinstance(raw_assignments, list) and raw_assignments:
        for item in raw_assignments:
            if isinstance(item, dict):
                uid = item.get('user_id', item.get('id'))
                shift = normalize_shift(item.get('shift'), default=default_shift)
            else:
                uid = item
                shift = default_shift
            if uid is None:
                continue
            uid = int(uid)
            if uid in seen:
                continue
            seen.add(uid)
            result.append((uid, shift))
        return result

    user_ids = entry.get('user_ids') or []
    if not isinstance(user_ids, list):
        raise ValidationError({'user_ids': 'Phải là danh sách user id.'})
    for uid in user_ids:
        if uid is None:
            continue
        uid = int(uid)
        if uid in seen:
            continue
        seen.add(uid)
        result.append((uid, default_shift))
    return result


def _shift_range(task: PersonnelTask):
    range_start = to_local_datetime(task.execution_date)
    range_end = to_local_datetime(task.end_date) or range_start
    return range_start, range_end


def _default_shift_for_task_date(task: PersonnelTask, work_date: date) -> str:
    return infer_shift_for_work_date(work_date, *_shift_range(task))


def get_task_daily_staffing(
    task: PersonnelTask,
    *,
    date_from: Optional[date] = None,
    date_to: Optional[date] = None,
) -> dict:
    qs = PersonnelTaskDailyStaffing.objects.filter(personnel_task=task).select_related('user')
    if date_from:
        qs = qs.filter(work_date__gte=date_from)
    if date_to:
        qs = qs.filter(work_date__lte=date_to)
    rows = list(qs.order_by('work_date', 'user_id'))
    rows = _filter_rows_to_task_window(task, rows, prune_out_of_window=True)
    rows = _filter_rows_to_assigned_pool(task.id, rows)
    start = _task_start_date(task)
    end = _task_end_date(task)
    return {
        'task_id': task.id,
        'start_date': start.isoformat() if start else None,
        'due_date': end.isoformat() if end else None,
        'staffing_summary': compute_task_staffing_summary(task.id, rows, task=task),
        'days': _serialize_day_rows(rows),
    }


def _iter_task_dates(task: PersonnelTask) -> List[date]:
    start = _task_start_date(task)
    end = _task_end_date(task)
    if not start or not end:
        return []
    if end < start:
        return []
    cursor = start
    dates: List[date] = []
    while cursor <= end:
        dates.append(cursor)
        cursor = cursor.fromordinal(cursor.toordinal() + 1)
    return dates


def sync_task_personnel_pool(
    task: PersonnelTask,
    user_ids: Iterable[int],
    *,
    auto_seed_daily: bool = False,
    role: str = '',
) -> None:
    """
    Đồng bộ pool UserBuildingAssignment và xóa lịch ngày của user bị loại.

    auto_seed_daily=True: nếu chưa có lịch ngày, seed toàn khoảng bằng pool.
    """
    # Id tài khoản đăng nhập → hồ sơ nhân viên (một người = một hồ sơ, services/people.py; 2026-11-28)
    from app.services.people import to_person_list
    pool = set(to_person_list([uid for uid in user_ids if uid is not None]))
    task_id = task.id

    if pool:
        from app.services.terminate_assignment_cutover import assert_users_assignable
        existing = set(
            UserBuildingAssignment.objects.filter(personnel_task_id=task_id)
            .values_list('user_id', flat=True)
        )
        assert_users_assignable(
            pool,
            field='user_ids',
            existing_ids=existing,
            only_new=True,
        )

    existing = set(
        UserBuildingAssignment.objects.filter(personnel_task_id=task_id)
        .values_list('user_id', flat=True)
    )
    to_create = pool - existing
    to_remove = existing - pool
    if to_remove:
        UserBuildingAssignment.objects.filter(
            personnel_task_id=task_id, user_id__in=to_remove
        ).delete()
    if to_create and task.building_id:
        UserBuildingAssignment.objects.bulk_create([
            UserBuildingAssignment(
                personnel_task_id=task_id,
                user_id=uid,
                building_id=task.building_id,
                role=role or '',
                status='active',
            )
            for uid in to_create
        ])

    if pool:
        PersonnelTaskDailyStaffing.objects.filter(personnel_task_id=task_id).exclude(
            user_id__in=pool,
        ).delete()
    else:
        PersonnelTaskDailyStaffing.objects.filter(personnel_task_id=task_id).delete()

    if not auto_seed_daily or not pool:
        return

    has_daily_rows = PersonnelTaskDailyStaffing.objects.filter(
        personnel_task_id=task_id
    ).exists()
    if has_daily_rows:
        return

    task_dates = _iter_task_dates(task)
    if not task_dates:
        return

    PersonnelTaskDailyStaffing.objects.bulk_create(
        [
            PersonnelTaskDailyStaffing(
                personnel_task_id=task_id,
                user_id=uid,
                work_date=work_date,
                shift=_default_shift_for_task_date(task, work_date),
            )
            for work_date in task_dates
            for uid in sorted(pool)
        ],
        ignore_conflicts=True,
    )


def sync_assignments_from_daily_staffing(task: PersonnelTask, *, role: str = '') -> None:
    user_ids = set(
        PersonnelTaskDailyStaffing.objects.filter(personnel_task_id=task.id)
        .values_list('user_id', flat=True)
        .distinct()
    )
    sync_task_personnel_pool(task, user_ids, role=role)


@transaction.atomic
def bulk_set_task_daily_staffing(
    task: PersonnelTask,
    *,
    days: List[dict],
    date_from: Optional[date] = None,
    date_to: Optional[date] = None,
    replace_range: bool = True,
    personnel_ids: Optional[Sequence[int]] = None,
    created_by=None,
    role: str = '',
) -> dict:
    """
    Cập nhật lịch nhân sự theo ngày.

    days: [
      { "work_date": "YYYY-MM-DD", "assignments": [{ "user_id": 1, "shift": "am" }] },
      # hoặc legacy: { "work_date": "...", "user_ids": [1, 2] }
    ]
    """
    parsed_days: List[tuple] = []
    all_user_ids: set = set()

    for entry in days:
        work_date = _to_date(entry.get('work_date'))
        if not work_date:
            raise ValidationError({'days': 'Mỗi phần tử cần work_date (YYYY-MM-DD).'})
        _validate_work_date_for_task(task, work_date)

        default_shift = _default_shift_for_task_date(task, work_date)
        try:
            assignments = _parse_day_assignments(entry, default_shift=default_shift)
        except ValidationError:
            raise
        except (TypeError, ValueError) as exc:
            raise ValidationError({'assignments': str(exc)}) from exc
        # Ca phải nằm trong khung giờ của việc (ngày đầu / cuối) — giao diện đã chặn, đây là lớp bảo đảm
        allowed = allowed_shifts_for_work_date(work_date, *_shift_range(task))
        assignments = [(uid, fit_shift(shift, allowed)) for uid, shift in assignments]

        parsed_days.append((work_date, assignments))
        all_user_ids.update(uid for uid, _ in assignments)

    if all_user_ids:
        from app.services.terminate_assignment_cutover import assert_users_assignable

        found = set(User.objects.filter(id__in=all_user_ids).values_list('id', flat=True))
        missing = all_user_ids - found
        if missing:
            raise ValidationError({'user_ids': f'Không tìm thấy user: {sorted(missing)}'})
        for work_date, assignments in parsed_days:
            day_ids = [uid for uid, _ in assignments]
            assert_users_assignable(day_ids, on_date=work_date, field='user_ids')

    dates_in_payload = {wd for wd, _ in parsed_days}
    from app.services.dashboard_schedule_cache import mark_dashboard_changed
    from app.services.telegram_service import queue_staffing_delta, snapshot_staffing
    before_staffing = snapshot_staffing(
        PersonnelTaskDailyStaffing.objects.filter(personnel_task_id=task.id)
    )

    if replace_range and date_from and date_to:
        PersonnelTaskDailyStaffing.objects.filter(
            personnel_task=task,
            work_date__gte=date_from,
            work_date__lte=date_to,
        ).delete()
    elif replace_range:
        PersonnelTaskDailyStaffing.objects.filter(personnel_task=task).delete()
    elif dates_in_payload:
        PersonnelTaskDailyStaffing.objects.filter(
            personnel_task=task,
            work_date__in=dates_in_payload,
        ).delete()

    to_create = [
        PersonnelTaskDailyStaffing(
            personnel_task=task,
            user_id=uid,
            work_date=wd,
            shift=shift,
            created_by=created_by,
        )
        for wd, assignments in parsed_days
        for uid, shift in assignments
    ]
    if to_create:
        PersonnelTaskDailyStaffing.objects.bulk_create(to_create, ignore_conflicts=True)

    if personnel_ids is not None:
        sync_task_personnel_pool(task, personnel_ids, role=role)
    else:
        sync_assignments_from_daily_staffing(task, role=role)
    if task.work_type == 'incident' and task.incident_id:
        queue_staffing_delta('incident', task.incident_id, before_staffing, getattr(created_by, 'pk', None))
    elif task.work_type == 'maintenance':
        queue_staffing_delta('maintenance', task.id, before_staffing, getattr(created_by, 'pk', None))
    mark_dashboard_changed()
    return get_task_daily_staffing(task, date_from=date_from, date_to=date_to)


def apply_days_or_seed_from_user_ids(
    task: PersonnelTask,
    *,
    days: Optional[List[dict]] = None,
    user_ids: Optional[Sequence[int]] = None,
    created_by=None,
    role: str = '',
) -> None:
    """
    Sau create/update PersonnelTask:
    - Nếu có days → bulk_set (replace toàn bộ).
    - Nếu không có days nhưng có user_ids → sync pool + auto-seed khi chưa có daily.
    """
    if days is not None:
        # NV trên lưới ngày phải nằm trong pool UBA — nếu không,
        # sync_task_personnel_pool(empty/partial) sẽ xóa sạch daily staffing vừa ghi.
        # (Gồm cả Người phụ trách nếu họ cũng được gán trên lưới thực hiện.)
        days_uids: set = set()
        for entry in days or []:
            try:
                for uid, _shift in _parse_day_assignments(entry, default_shift='full'):
                    days_uids.add(int(uid))
            except (TypeError, ValueError, ValidationError):
                continue
        if user_ids is not None:
            pool = sorted(
                {int(u) for u in user_ids if u is not None} | days_uids
            )
        else:
            pool = sorted(days_uids)
        bulk_set_task_daily_staffing(
            task,
            days=days,
            replace_range=True,
            personnel_ids=pool,
            created_by=created_by,
            role=role,
        )
        return

    if user_ids is not None:
        sync_task_personnel_pool(
            task,
            user_ids,
            auto_seed_daily=True,
            role=role,
        )


def serialize_daily_staffing_compact(task: PersonnelTask, rows=None) -> dict:
    """Payload gọn để nhúng vào PersonnelTaskSerializer."""
    if rows is None:
        rows = list(
            PersonnelTaskDailyStaffing.objects.filter(personnel_task_id=task.id)
            .select_related('user')
            .order_by('work_date', 'user_id')
        )
    rows = _filter_rows_to_task_window(task, rows, prune_out_of_window=False)
    rows = _filter_rows_to_assigned_pool(task.id, rows, prune_orphans=False)
    return {
        'staffing_summary': compute_task_staffing_summary(task.id, rows, task=task),
        'days': _serialize_day_rows(rows),
    }


def load_daily_user_ids_by_task_date(
    task_ids: Iterable[int],
) -> Dict[int, Dict[str, set]]:
    """{task_id: {YYYY-MM-DD: set(user_id)}} — dùng cho HR / schedule."""
    result: Dict[int, Dict[str, set]] = defaultdict(lambda: defaultdict(set))
    ids = list(task_ids)
    if not ids:
        return result
    for task_id, user_id, work_date in PersonnelTaskDailyStaffing.objects.filter(
        personnel_task_id__in=ids,
    ).values_list('personnel_task_id', 'user_id', 'work_date'):
        result[task_id][work_date.isoformat()].add(user_id)
    return result


def load_daily_user_weights_by_task_date(
    task_ids: Iterable[int],
) -> Dict[int, Dict[str, Dict[int, float]]]:
    """{task_id: {YYYY-MM-DD: {user_id: day_weight}}} — full=1.0, am/pm=0.5."""
    result: Dict[int, Dict[str, Dict[int, float]]] = defaultdict(
        lambda: defaultdict(dict)
    )
    ids = list(task_ids)
    if not ids:
        return result
    for task_id, user_id, work_date, shift in PersonnelTaskDailyStaffing.objects.filter(
        personnel_task_id__in=ids,
    ).values_list('personnel_task_id', 'user_id', 'work_date', 'shift'):
        result[task_id][work_date.isoformat()][user_id] = weight_from_shift(shift)
    return result


def task_has_daily_staffing(task_id: int) -> bool:
    return PersonnelTaskDailyStaffing.objects.filter(personnel_task_id=task_id).exists()
