"""Daily staffing for Repair (Sửa chữa)."""
from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime
from typing import Dict, Iterable, List, Optional, Sequence

from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from app.models import Repair, RepairDailyStaffing, User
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


def _normalize_user_ids(raw) -> List[int]:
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


def _repair_start_date(repair: Repair) -> Optional[date]:
    return _to_date(repair.receive_date)


def _repair_end_date(repair: Repair) -> Optional[date]:
    end = _to_date(repair.actual_return_date) or _to_date(repair.expected_return_date)
    start = _repair_start_date(repair)
    if end is None:
        return start
    return end


def _shift_range(repair: Repair):
    range_start = to_local_datetime(repair.receive_date)
    range_end = (
        to_local_datetime(repair.actual_return_date)
        or to_local_datetime(repair.expected_return_date)
        or range_start
    )
    return range_start, range_end


def _default_shift_for_work_date(repair: Repair, work_date: date) -> str:
    return infer_shift_for_work_date(work_date, *_shift_range(repair))


DONE_STATUSES = ('completed', 'returned')


def fit_repair_daily_staffing_to_window(repair: Repair) -> int:
    """Đổi giờ nhận / trả (kể cả server tự đặt ngày trả khi hoàn thành) → ca ngày đầu / cuối về ca hợp lệ.

    Phiếu đã xong (Hoàn thành / Đã trả) mà xong sớm: bỏ ô lưới SAU ngày hoàn thành — như Hạng mục nhỏ / Bảo trì
    (`prune_*_out_of_window`). Trước 2026-12-03 Sửa chữa chỉ chỉnh ca nên phiếu dự kiến 26–28/11 xong 10:05 26/11
    vẫn giữ 27–28/11 → 2,5 công và lịch bị chiếm ảo (lộ trình C1). Phiếu đang làm có `actual_return_date` cũ
    không bị xóa ô; mở lại phiếu không tự thêm lại ô.
    """
    from django.db import connection

    if RepairDailyStaffing._meta.db_table not in connection.introspection.table_names():
        return 0
    qs = RepairDailyStaffing.objects.filter(repair_id=repair.id)
    removed = 0
    done_day = _to_date(repair.actual_return_date) if repair.status in DONE_STATUSES else None
    if done_day is not None:
        removed, _ = qs.filter(work_date__gt=done_day).delete()
    return int(removed or 0) + fit_rows_to_window(qs, *_shift_range(repair))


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


def _serialize_day_rows(rows: Iterable[RepairDailyStaffing]) -> List[dict]:
    by_date: Dict[str, List[RepairDailyStaffing]] = defaultdict(list)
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


def compute_repair_staffing_summary(
    repair_id: int,
    rows: Optional[Sequence[RepairDailyStaffing]] = None,
    *,
    repair: Optional[Repair] = None,
) -> dict:
    if rows is None:
        rows = list(
            RepairDailyStaffing.objects.filter(repair_id=repair_id).only(
                'work_date', 'user_id', 'shift'
            )
        )
    by_date: Dict[str, float] = defaultdict(float)
    by_date_headcount: Dict[str, int] = defaultdict(int)
    for row in rows:
        key = row.work_date.isoformat()
        by_date[key] += weight_from_shift(getattr(row, 'shift', None))
        by_date_headcount[key] += 1
    headcounts = list(by_date_headcount.values())
    total = round(sum(by_date.values()), 2)
    return {
        'staffing_mode': 'daily' if rows else 'assignment_only',
        'min_headcount': min(headcounts) if headcounts else None,
        'max_headcount': max(headcounts) if headcounts else None,
        'total_person_days': total,
        'by_date': {k: by_date_headcount[k] for k in sorted(by_date_headcount)},
        'by_date_person_days': {k: round(by_date[k], 2) for k in sorted(by_date)},
    }


def sync_assigned_to_ids_from_daily_staffing(repair: Repair) -> None:
    user_ids = sorted(
        set(
            RepairDailyStaffing.objects.filter(repair_id=repair.id)
            .values_list('user_id', flat=True)
            .distinct()
        )
    )
    if list(repair.assigned_to_ids or []) != user_ids:
        repair.assigned_to_ids = user_ids
        repair.save(update_fields=['assigned_to_ids', 'updated_at'])


def seed_daily_from_assigned_ids(repair: Repair, *, created_by=None) -> None:
    pool = _normalize_user_ids(repair.assigned_to_ids)
    start = _repair_start_date(repair)
    end = _repair_end_date(repair) or start
    if not pool or not start:
        return
    if RepairDailyStaffing.objects.filter(repair_id=repair.id).exists():
        return
    work_dates = []
    cur = start
    while cur <= end:
        work_dates.append(cur)
        cur = date.fromordinal(cur.toordinal() + 1)
    RepairDailyStaffing.objects.bulk_create(
        [
            RepairDailyStaffing(
                repair_id=repair.id,
                user_id=uid,
                work_date=work_date,
                shift=_default_shift_for_work_date(repair, work_date),
                created_by=created_by,
            )
            for work_date in work_dates
            for uid in pool
        ],
        ignore_conflicts=True,
    )


@transaction.atomic
def bulk_set_repair_daily_staffing(
    repair: Repair,
    *,
    days: List[dict],
    date_from: Optional[date] = None,
    date_to: Optional[date] = None,
    replace_range: bool = True,
    assigned_ids: Optional[Sequence[int]] = None,
    created_by=None,
) -> dict:
    parsed_days: List[tuple] = []
    all_user_ids: set = set()

    for entry in days:
        work_date = _to_date(entry.get('work_date'))
        if not work_date:
            raise ValidationError({'days': 'Mỗi phần tử cần work_date (YYYY-MM-DD).'})
        default_shift = _default_shift_for_work_date(repair, work_date)
        try:
            assignments = _parse_day_assignments(entry, default_shift=default_shift)
        except ValidationError:
            raise
        except (TypeError, ValueError) as exc:
            raise ValidationError({'assignments': str(exc)}) from exc
        allowed = allowed_shifts_for_work_date(work_date, *_shift_range(repair))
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
    before_staffing = snapshot_staffing(RepairDailyStaffing.objects.filter(repair_id=repair.id))

    if replace_range and date_from and date_to:
        RepairDailyStaffing.objects.filter(
            repair=repair,
            work_date__gte=date_from,
            work_date__lte=date_to,
        ).delete()
    elif replace_range:
        RepairDailyStaffing.objects.filter(repair=repair).delete()
    elif dates_in_payload:
        RepairDailyStaffing.objects.filter(
            repair=repair,
            work_date__in=dates_in_payload,
        ).delete()

    to_create = [
        RepairDailyStaffing(
            repair=repair,
            user_id=uid,
            work_date=wd,
            shift=shift,
            created_by=created_by,
        )
        for wd, assignments in parsed_days
        for uid, shift in assignments
    ]
    if to_create:
        RepairDailyStaffing.objects.bulk_create(to_create, ignore_conflicts=True)

    if assigned_ids is not None:
        repair.assigned_to_ids = _normalize_user_ids(assigned_ids)
        repair.save(update_fields=['assigned_to_ids', 'updated_at'])
    else:
        sync_assigned_to_ids_from_daily_staffing(repair)

    queue_staffing_delta('repair', repair.id, before_staffing, getattr(created_by, 'pk', None))
    mark_dashboard_changed()
    return get_repair_daily_staffing(repair, date_from=date_from, date_to=date_to)


def get_repair_daily_staffing(
    repair: Repair,
    *,
    date_from: Optional[date] = None,
    date_to: Optional[date] = None,
) -> dict:
    qs = RepairDailyStaffing.objects.filter(repair=repair).select_related('user')
    if date_from:
        qs = qs.filter(work_date__gte=date_from)
    if date_to:
        qs = qs.filter(work_date__lte=date_to)
    rows = list(qs.order_by('work_date', 'user_id'))
    return {
        'staffing_summary': compute_repair_staffing_summary(repair.id, rows, repair=repair),
        'days': _serialize_day_rows(rows),
    }


def apply_days_or_seed_from_assigned_ids(
    repair: Repair,
    *,
    days: Optional[List[dict]] = None,
    assigned_ids: Optional[Sequence[int]] = None,
    created_by=None,
) -> None:
    if days is not None:
        pool = list(assigned_ids) if assigned_ids is not None else None
        if pool is None:
            pool = sorted({
                int(uid)
                for entry in days
                for uid, _shift in _parse_day_assignments(entry, default_shift='full')
            })
        bulk_set_repair_daily_staffing(
            repair,
            days=days,
            replace_range=True,
            assigned_ids=pool,
            created_by=created_by,
        )
        return

    if assigned_ids is not None:
        repair.assigned_to_ids = _normalize_user_ids(assigned_ids)
        repair.save(update_fields=['assigned_to_ids', 'updated_at'])
        if not RepairDailyStaffing.objects.filter(repair_id=repair.id).exists():
            seed_daily_from_assigned_ids(repair, created_by=created_by)


def serialize_daily_staffing_compact(repair: Repair, rows=None) -> dict:
    if rows is None:
        rows = list(
            RepairDailyStaffing.objects.filter(repair_id=repair.id)
            .select_related('user')
            .order_by('work_date', 'user_id')
        )
    return {
        'staffing_summary': compute_repair_staffing_summary(repair.id, rows, repair=repair),
        'days': _serialize_day_rows(rows),
    }


def load_daily_user_ids_by_repair_date(
    repair_ids: Iterable[int],
) -> Dict[int, Dict[str, set]]:
    result: Dict[int, Dict[str, set]] = defaultdict(lambda: defaultdict(set))
    ids = list(repair_ids)
    if not ids:
        return result
    for repair_id, user_id, work_date in RepairDailyStaffing.objects.filter(
        repair_id__in=ids,
    ).values_list('repair_id', 'user_id', 'work_date'):
        result[repair_id][work_date.isoformat()].add(user_id)
    return result


def load_daily_user_weights_by_repair_date(
    repair_ids: Iterable[int],
) -> Dict[int, Dict[str, Dict[int, float]]]:
    """{repair_id: {YYYY-MM-DD: {user_id: day_weight}}} — full=1.0, am/pm=0.5."""
    result: Dict[int, Dict[str, Dict[int, float]]] = defaultdict(
        lambda: defaultdict(dict)
    )
    ids = list(repair_ids)
    if not ids:
        return result
    for repair_id, user_id, work_date, shift in RepairDailyStaffing.objects.filter(
        repair_id__in=ids,
    ).values_list('repair_id', 'user_id', 'work_date', 'shift'):
        result[repair_id][work_date.isoformat()][user_id] = weight_from_shift(shift)
    return result


def parse_days_payload(raw) -> Optional[List[dict]]:
    """Parse days from JSON body or FormData string."""
    if raw is None:
        return None
    if isinstance(raw, list):
        return raw
    if isinstance(raw, str):
        text = raw.strip()
        if not text:
            return []
        import json
        try:
            parsed = json.loads(text)
        except (json.JSONDecodeError, TypeError):
            raise ValidationError({'days': 'days phải là JSON array.'})
        if not isinstance(parsed, list):
            raise ValidationError({'days': 'days phải là JSON array.'})
        return parsed
    raise ValidationError({'days': 'days không hợp lệ.'})
