"""Daily staffing for ConstructionWork (Hạng mục nhỏ)."""
from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime
from typing import Dict, Iterable, List, Optional, Sequence

from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from app.models import (
    ConstructionWork,
    ConstructionWorkAssignment,
    ConstructionWorkDailyStaffing,
    User,
)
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


def _normalize_employee_ids(raw) -> List[int]:
    ids: List[int] = []
    if not raw:
        return ids
    if not isinstance(raw, list):
        raw = [raw]
    for item in raw:
        if isinstance(item, dict):
            try:
                ids.append(int(item.get('id')))
            except (TypeError, ValueError):
                continue
        else:
            try:
                ids.append(int(item))
            except (TypeError, ValueError):
                continue
    return sorted(set(ids))


def _work_start_date(work: ConstructionWork) -> Optional[date]:
    return _to_date(work.start_date)


def _work_end_date(work: ConstructionWork) -> Optional[date]:
    end = _to_date(work.end_date)
    start = _work_start_date(work)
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


def _assigned_user_ids(work: ConstructionWork) -> set:
    ids = set(_normalize_employee_ids(work.employee_ids))
    if work.employee_id:
        ids.add(work.employee_id)
    return ids


def compute_work_staffing_summary(
    work_id: int,
    rows: Optional[Sequence[ConstructionWorkDailyStaffing]] = None,
    *,
    work: Optional[ConstructionWork] = None,
) -> dict:
    if rows is None:
        rows = list(
            ConstructionWorkDailyStaffing.objects.filter(construction_work_id=work_id).only(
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


def _is_work_date_within_window(work: ConstructionWork, work_date: date) -> bool:
    start = _work_start_date(work)
    end = _work_end_date(work)
    if start and work_date < start:
        return False
    if end and work_date > end:
        return False
    return True


def _validate_work_date(work: ConstructionWork, work_date: date) -> None:
    start = _work_start_date(work)
    end = _work_end_date(work)
    if start and work_date < start:
        raise ValidationError({
            'work_date': f'Ngày {work_date.isoformat()} trước ngày bắt đầu ({start.isoformat()}).'
        })
    if end and work_date > end:
        raise ValidationError({
            'work_date': f'Ngày {work_date.isoformat()} sau ngày kết thúc ({end.isoformat()}).'
        })


def _filter_rows_to_window(
    work: ConstructionWork,
    rows: Sequence[ConstructionWorkDailyStaffing],
    *,
    prune_out_of_window: bool = False,
) -> List[ConstructionWorkDailyStaffing]:
    valid = [r for r in rows if _is_work_date_within_window(work, r.work_date)]
    if prune_out_of_window:
        stale = sorted({r.work_date for r in rows if not _is_work_date_within_window(work, r.work_date)})
        if stale:
            ConstructionWorkDailyStaffing.objects.filter(
                construction_work_id=work.id,
                work_date__in=stale,
            ).delete()
    return valid


def _filter_rows_to_pool(
    work: ConstructionWork,
    rows: Sequence[ConstructionWorkDailyStaffing],
    *,
    prune_orphans: bool = True,
) -> List[ConstructionWorkDailyStaffing]:
    assigned = _assigned_user_ids(work)
    if not assigned:
        orphan_ids = {r.user_id for r in rows}
        if prune_orphans and orphan_ids:
            ConstructionWorkDailyStaffing.objects.filter(
                construction_work_id=work.id,
                user_id__in=orphan_ids,
            ).delete()
        return []
    valid = [r for r in rows if r.user_id in assigned]
    orphan_ids = {r.user_id for r in rows if r.user_id not in assigned}
    if prune_orphans and orphan_ids:
        ConstructionWorkDailyStaffing.objects.filter(
            construction_work_id=work.id,
            user_id__in=orphan_ids,
        ).delete()
    return valid


def prune_work_daily_staffing_out_of_window(work: ConstructionWork) -> int:
    from django.db import connection

    if 'construction_work_daily_staffing' not in connection.introspection.table_names():
        return 0

    qs = ConstructionWorkDailyStaffing.objects.filter(construction_work_id=work.id)
    start = _work_start_date(work)
    end = _work_end_date(work)
    if start and end:
        stale_qs = qs.filter(Q(work_date__lt=start) | Q(work_date__gt=end))
    elif start:
        stale_qs = qs.filter(work_date__lt=start)
    elif end:
        stale_qs = qs.filter(work_date__gt=end)
    else:
        return 0
    deleted, _ = stale_qs.delete()
    # Đổi giờ bắt đầu / kết thúc → ca ngày đầu / cuối về ca hợp lệ
    fit_rows_to_window(qs, *_shift_range(work))
    return int(deleted or 0)


def _serialize_day_rows(rows: Iterable[ConstructionWorkDailyStaffing]) -> List[dict]:
    by_date: Dict[str, List[ConstructionWorkDailyStaffing]] = defaultdict(list)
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


def _shift_range(work: ConstructionWork):
    range_start = to_local_datetime(work.start_date)
    range_end = to_local_datetime(work.end_date) or range_start
    return range_start, range_end


def _default_shift_for_work_date(work: ConstructionWork, work_date: date) -> str:
    return infer_shift_for_work_date(work_date, *_shift_range(work))


def get_work_daily_staffing(
    work: ConstructionWork,
    *,
    date_from: Optional[date] = None,
    date_to: Optional[date] = None,
) -> dict:
    qs = ConstructionWorkDailyStaffing.objects.filter(
        construction_work=work
    ).select_related('user')
    if date_from:
        qs = qs.filter(work_date__gte=date_from)
    if date_to:
        qs = qs.filter(work_date__lte=date_to)
    rows = list(qs.order_by('work_date', 'user_id'))
    rows = _filter_rows_to_window(work, rows, prune_out_of_window=True)
    rows = _filter_rows_to_pool(work, rows)
    start = _work_start_date(work)
    end = _work_end_date(work)
    return {
        'work_id': work.id,
        'start_date': start.isoformat() if start else None,
        'due_date': end.isoformat() if end else None,
        'staffing_summary': compute_work_staffing_summary(work.id, rows, work=work),
        'days': _serialize_day_rows(rows),
    }


def _iter_work_dates(work: ConstructionWork) -> List[date]:
    start = _work_start_date(work)
    end = _work_end_date(work)
    if not start or not end or end < start:
        return []
    cursor = start
    dates: List[date] = []
    while cursor <= end:
        dates.append(cursor)
        cursor = cursor.fromordinal(cursor.toordinal() + 1)
    return dates


def sync_work_personnel_pool(
    work: ConstructionWork,
    user_ids: Iterable[int],
    *,
    auto_seed_daily: bool = False,
) -> None:
    """Đồng bộ employee_ids + ConstructionWorkAssignment; tùy chọn seed daily."""
    # Id tài khoản đăng nhập → hồ sơ nhân viên (một người = một hồ sơ, services/people.py; 2026-11-28)
    from app.services.people import to_person_list
    pool = sorted(set(to_person_list([uid for uid in user_ids if uid is not None])))
    if pool:
        from app.services.terminate_assignment_cutover import assert_users_assignable
        existing = set(
            ConstructionWorkAssignment.objects.filter(construction_work_id=work.id)
            .values_list('user_id', flat=True)
        )
        existing.update(int(x) for x in (work.employee_ids or []) if x is not None)
        assert_users_assignable(
            pool,
            field='employee_ids',
            existing_ids=existing,
            only_new=True,
        )

    work.employee_ids = pool
    work.employee_id = pool[0] if pool else None
    work.save(update_fields=['employee_ids', 'employee'])

    existing = set(
        ConstructionWorkAssignment.objects.filter(construction_work_id=work.id)
        .values_list('user_id', flat=True)
    )
    to_create = set(pool) - existing
    to_remove = existing - set(pool)
    if to_remove:
        ConstructionWorkAssignment.objects.filter(
            construction_work_id=work.id, user_id__in=to_remove
        ).delete()
    if to_create:
        ConstructionWorkAssignment.objects.bulk_create([
            ConstructionWorkAssignment(construction_work_id=work.id, user_id=uid, status='active')
            for uid in to_create
        ])

    if pool:
        ConstructionWorkDailyStaffing.objects.filter(construction_work_id=work.id).exclude(
            user_id__in=pool,
        ).delete()
    else:
        ConstructionWorkDailyStaffing.objects.filter(construction_work_id=work.id).delete()

    if not auto_seed_daily or not pool:
        return

    if ConstructionWorkDailyStaffing.objects.filter(construction_work_id=work.id).exists():
        return

    work_dates = _iter_work_dates(work)
    if not work_dates:
        return

    ConstructionWorkDailyStaffing.objects.bulk_create(
        [
            ConstructionWorkDailyStaffing(
                construction_work_id=work.id,
                user_id=uid,
                work_date=work_date,
                shift=_default_shift_for_work_date(work, work_date),
            )
            for work_date in work_dates
            for uid in pool
        ],
        ignore_conflicts=True,
    )


def sync_assignments_from_daily_staffing(work: ConstructionWork) -> None:
    user_ids = set(
        ConstructionWorkDailyStaffing.objects.filter(construction_work_id=work.id)
        .values_list('user_id', flat=True)
        .distinct()
    )
    sync_work_personnel_pool(work, user_ids)


@transaction.atomic
def bulk_set_work_daily_staffing(
    work: ConstructionWork,
    *,
    days: List[dict],
    date_from: Optional[date] = None,
    date_to: Optional[date] = None,
    replace_range: bool = True,
    personnel_ids: Optional[Sequence[int]] = None,
    created_by=None,
) -> dict:
    parsed_days: List[tuple] = []
    all_user_ids: set = set()

    for entry in days:
        work_date = _to_date(entry.get('work_date'))
        if not work_date:
            raise ValidationError({'days': 'Mỗi phần tử cần work_date (YYYY-MM-DD).'})
        _validate_work_date(work, work_date)

        default_shift = _default_shift_for_work_date(work, work_date)
        try:
            assignments = _parse_day_assignments(entry, default_shift=default_shift)
        except ValidationError:
            raise
        except (TypeError, ValueError) as exc:
            raise ValidationError({'assignments': str(exc)}) from exc
        allowed = allowed_shifts_for_work_date(work_date, *_shift_range(work))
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
        ConstructionWorkDailyStaffing.objects.filter(construction_work_id=work.id)
    )

    if replace_range and date_from and date_to:
        ConstructionWorkDailyStaffing.objects.filter(
            construction_work=work,
            work_date__gte=date_from,
            work_date__lte=date_to,
        ).delete()
    elif replace_range:
        ConstructionWorkDailyStaffing.objects.filter(construction_work=work).delete()
    elif dates_in_payload:
        ConstructionWorkDailyStaffing.objects.filter(
            construction_work=work,
            work_date__in=dates_in_payload,
        ).delete()

    to_create = [
        ConstructionWorkDailyStaffing(
            construction_work=work,
            user_id=uid,
            work_date=wd,
            shift=shift,
            created_by=created_by,
        )
        for wd, assignments in parsed_days
        for uid, shift in assignments
    ]
    if to_create:
        ConstructionWorkDailyStaffing.objects.bulk_create(to_create, ignore_conflicts=True)

    if personnel_ids is not None:
        sync_work_personnel_pool(work, personnel_ids)
    else:
        sync_assignments_from_daily_staffing(work)
    queue_staffing_delta('construction', work.id, before_staffing, getattr(created_by, 'pk', None))
    mark_dashboard_changed()
    return get_work_daily_staffing(work, date_from=date_from, date_to=date_to)


def apply_days_or_seed_from_employee_ids(
    work: ConstructionWork,
    *,
    days: Optional[List[dict]] = None,
    employee_ids: Optional[Sequence[int]] = None,
    created_by=None,
) -> None:
    if days is not None:
        pool = list(employee_ids) if employee_ids is not None else None
        if pool is None:
            pool = sorted({
                int(uid)
                for entry in days
                for uid, _shift in _parse_day_assignments(entry, default_shift='full')
            })
        bulk_set_work_daily_staffing(
            work,
            days=days,
            replace_range=True,
            personnel_ids=pool,
            created_by=created_by,
        )
        return

    if employee_ids is not None:
        sync_work_personnel_pool(work, employee_ids, auto_seed_daily=True)


def serialize_daily_staffing_compact(work: ConstructionWork, rows=None) -> dict:
    if rows is None:
        rows = list(
            ConstructionWorkDailyStaffing.objects.filter(construction_work_id=work.id)
            .select_related('user')
            .order_by('work_date', 'user_id')
        )
    rows = _filter_rows_to_window(work, rows, prune_out_of_window=False)
    rows = _filter_rows_to_pool(work, rows, prune_orphans=False)
    return {
        'staffing_summary': compute_work_staffing_summary(work.id, rows, work=work),
        'days': _serialize_day_rows(rows),
    }


def load_daily_user_ids_by_work_date(
    work_ids: Iterable[int],
) -> Dict[int, Dict[str, set]]:
    result: Dict[int, Dict[str, set]] = defaultdict(lambda: defaultdict(set))
    ids = list(work_ids)
    if not ids:
        return result
    for work_id, user_id, work_date in ConstructionWorkDailyStaffing.objects.filter(
        construction_work_id__in=ids,
    ).values_list('construction_work_id', 'user_id', 'work_date'):
        result[work_id][work_date.isoformat()].add(user_id)
    return result


def load_daily_user_weights_by_work_date(
    work_ids: Iterable[int],
) -> Dict[int, Dict[str, Dict[int, float]]]:
    """{work_id: {YYYY-MM-DD: {user_id: day_weight}}} — full=1.0, am/pm=0.5."""
    result: Dict[int, Dict[str, Dict[int, float]]] = defaultdict(
        lambda: defaultdict(dict)
    )
    ids = list(work_ids)
    if not ids:
        return result
    for work_id, user_id, work_date, shift in ConstructionWorkDailyStaffing.objects.filter(
        construction_work_id__in=ids,
    ).values_list('construction_work_id', 'user_id', 'work_date', 'shift'):
        result[work_id][work_date.isoformat()][user_id] = weight_from_shift(shift)
    return result
