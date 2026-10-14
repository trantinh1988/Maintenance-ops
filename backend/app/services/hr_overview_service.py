"""
HR Overview — tổng hợp KPI Nhân sự / Chấm công / phân bổ Phòng Kỹ thuật.

Công thức Kỹ thuật (theo ngày):
  OnSite   = distinct NV có lịch công tác còn hiệu lực (chưa hoàn thành / không tạm ngưng)
  OnLeave  = distinct NV nghỉ phép trong ngày
  AtOffice = |Total| − |OnSite ∪ OnLeave|
             (lịch đã Hoàn thành trong ngày không còn tính Ngoài CT)
  Dự án    = status lấy từ Project (khớp Lịch công tác), không dùng ProjectTask.status
"""
from __future__ import annotations

import calendar
import logging
from collections import defaultdict
from datetime import date, datetime, time, timedelta

from django.db.models import Q
from django.utils import timezone

logger = logging.getLogger(__name__)

KY_THUAT_DEPT = 'kỹ thuật'
EXTERNAL_DEPT = 'đội ngoài'
EXCLUDED_TIMESHEET_DEPTS = frozenset({'đội ngoài', 'giám đốc'})

LEAVE_TIMESHEET_STATUSES = frozenset({'LEAVE', 'MORNING', 'AFTERNOON'})
PRESENT_TIMESHEET = frozenset({'FULL'})

# Trạng thái còn đang ngoài công trình (khớp Lịch công tác)
ACTIVE_SITE_STATUSES = frozenset({
    'pending', 'active', 'in_progress', 'planning', 'approved',
    'received', 'assigned', 'open',
})
# Đã xong trong ngày → không còn tính Ngoài CT (về Văn phòng chiều)
COMPLETED_SITE_STATUSES = frozenset({
    'completed', 'done', 'returned', 'closed', 'resolved',
})


def _normalize_dept(department: str | None) -> str:
    if not department:
        return ''
    return department.strip().casefold()


def _is_ky_thuat(department: str | None) -> bool:
    return _normalize_dept(department) == KY_THUAT_DEPT


def _is_external(department: str | None) -> bool:
    return _normalize_dept(department) == EXTERNAL_DEPT


def _is_timesheet_dept(department: str | None) -> bool:
    if not department:
        return False
    return _normalize_dept(department) not in EXCLUDED_TIMESHEET_DEPTS


def _to_dt(value) -> datetime | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        if value.tzinfo is not None:
            try:
                from zoneinfo import ZoneInfo
                local = value.astimezone(ZoneInfo('Asia/Ho_Chi_Minh'))
            except Exception:
                local = value
            return local.replace(tzinfo=None)
        return value
    if isinstance(value, date):
        return datetime.combine(value, time(0, 0))
    if isinstance(value, str):
        raw = value.strip()
        if not raw:
            return None
        try:
            parsed = datetime.fromisoformat(raw.replace('Z', '+00:00'))
            return _to_dt(parsed)
        except ValueError:
            try:
                return datetime.combine(date.fromisoformat(raw[:10]), time(0, 0))
            except ValueError:
                return None
    return None


def _to_date(value) -> date | None:
    dt = _to_dt(value)
    return dt.date() if dt else None


def _normalize_date_set(raw) -> set[str]:
    if not raw:
        return set()
    if isinstance(raw, str):
        raw = [raw]
    if not isinstance(raw, (list, tuple, set)):
        return set()
    out = set()
    for item in raw:
        if item is None:
            continue
        if isinstance(item, dict):
            item = item.get('date')
        s = str(item).strip()
        if len(s) >= 10:
            out.add(s[:10])
    return out


def _extract_user_ids(raw) -> list[int]:
    if not raw:
        return []
    if not isinstance(raw, (list, tuple)):
        raw = [raw]
    ids: list[int] = []
    seen: set[int] = set()
    for item in raw:
        uid = None
        if isinstance(item, dict):
            uid = item.get('id') or item.get('user_id') or item.get('user')
        elif isinstance(item, int):
            uid = item
        elif isinstance(item, str) and item.strip().isdigit():
            uid = int(item.strip())
        if uid is None:
            continue
        try:
            uid = int(uid)
        except (TypeError, ValueError):
            continue
        if uid in seen:
            continue
        seen.add(uid)
        ids.append(uid)
    return ids


def _date_in_span(day: date, start, end, excluded=None, *, skip_excluded: bool = True) -> bool:
    """
    Ngày có trong khoảng [start, end]?
    - skip_excluded=True: bỏ ngày trong excluded_dates (phù hợp OT).
    - skip_excluded=False: vẫn tính — khớp Lịch công tác (dòng tạm ngưng vẫn hiện cột Nhân viên).
    """
    start_d = _to_date(start)
    if not start_d:
        return False
    end_d = _to_date(end) or start_d
    if end_d < start_d:
        end_d = start_d
    if not (start_d <= day <= end_d):
        return False
    if skip_excluded and day.isoformat() in _normalize_date_set(excluded):
        return False
    return True


def _month_bounds(year: int, month: int) -> tuple[date, date]:
    last = calendar.monthrange(year, month)[1]
    return date(year, month, 1), date(year, month, last)


def _iter_days(start: date, end: date):
    cur = start
    while cur <= end:
        yield cur
        cur += timedelta(days=1)


def _repair_building_name(repair) -> str:
    name = (getattr(repair, 'building_name', None) or '').strip()
    if name:
        return name
    equipment = getattr(repair, 'equipment', None)
    if equipment is not None:
        eq_name = (getattr(equipment, 'building_name', None) or '').strip()
        if eq_name:
            return eq_name
        building = getattr(equipment, 'building', None)
        if building is not None:
            return (getattr(building, 'name', None) or '').strip()
    return ''


def _normalize_work_status(status: str | None) -> str:
    return (status or '').strip().lower()


def _is_active_site_status(status: str | None) -> bool:
    s = _normalize_work_status(status)
    if not s:
        return True  # thiếu status → coi như còn việc
    if s in COMPLETED_SITE_STATUSES or s in ('cancelled', 'deleted', 'inactive', 'paused'):
        return False
    if s in ACTIVE_SITE_STATUSES:
        return True
    # Trạng thái lạ: ưu tiên còn ngoài CT
    return True


def _day_marked_ot(day: date, overtime_dates, overtime_date_notes) -> bool:
    """True nếu ngày được gắn OT trên Lịch công tác (overtime_dates / khoản ngoài giờ)."""
    day_str = day.isoformat()
    if day_str in _normalize_date_set(overtime_dates):
        return True
    notes = overtime_date_notes if isinstance(overtime_date_notes, dict) else {}
    entry = None
    for key, val in notes.items():
        if str(key)[:10] == day_str:
            entry = val
            break
    if not isinstance(entry, dict):
        return False
    if entry.get('cleared') or entry.get('ot_cleared'):
        return False
    t_from = entry.get('time_from') or entry.get('from')
    t_to = entry.get('time_to') or entry.get('to')
    return bool(t_from and t_to)


def _add_assignment(
    result: dict,
    day: date,
    user_id: int,
    building_name: str,
    status: str | None,
    *,
    is_ot: bool = False,
):
    building = (building_name or '').strip() or 'Công trình'
    result[day][user_id].append({
        'building': building,
        'status': _normalize_work_status(status),
        'is_ot': bool(is_ot),
    })


def _get_business_hour_end() -> time:
    try:
        from app.models import WorkScheduleSettings
        settings = WorkScheduleSettings.objects.first()
        if settings and settings.business_hour_end:
            return settings.business_hour_end
    except Exception:
        pass
    return time(17, 0)


def _is_after_business_hours(day: date) -> bool:
    """
    Chỉ áp dụng cho *hôm nay* sau giờ HC (mặc định 17:00).
    Ngày quá khứ / tương lai xem theo lịch trong ngày (không lọc OT).
    """
    today = timezone.localdate()
    if day != today:
        return False
    now = timezone.localtime()
    return now.time() >= _get_business_hour_end()


def _is_historical_site_status(status: str | None) -> bool:
    """Ngày quá khứ: đếm mọi lịch đã gắn trong ngày (kể cả đã hoàn thành), trừ hủy/tạm ngưng."""
    s = _normalize_work_status(status)
    if not s:
        return True
    if s in ('cancelled', 'deleted', 'inactive', 'paused'):
        return False
    return True


def _is_past_overview_day(day: date | None) -> bool:
    return bool(day and day < timezone.localdate())


class HROverviewService:
    """Tổng hợp dữ liệu trang Tổng quan Nhân sự."""

    # ── Workforce ─────────────────────────────────────────────────────────────

    @classmethod
    def _load_employees(cls):
        from app.models import User
        from app.constants import UserRole

        rows = list(
            User.objects.filter(role=UserRole.TECHNICIAN).values(
                'id', 'full_name', 'username', 'department', 'employee_code',
                'status', 'is_terminated', 'contract_type', 'termination_date',
            )
        )
        # Tài khoản tạo từ tab Quản trị có thể gán vai trò kỹ thuật viên
        # nhưng không có mã NV — đó không phải hồ sơ nhân sự.
        return [row for row in rows if (row.get('employee_code') or '').strip()]

    @classmethod
    def _workforce_snapshot(cls, employees: list[dict], month_start: date | None = None, month_end: date | None = None) -> dict:
        internal = [e for e in employees if not _is_external(e.get('department'))]
        active = [e for e in internal if e.get('status') == 'active' and not e.get('is_terminated')]
        terminated = [e for e in internal if e.get('is_terminated')]
        if month_start and month_end:
            terminated_in_period = [
                e for e in terminated
                if e.get('termination_date') and month_start <= e['termination_date'] <= month_end
            ]
            terminated_count = len(terminated_in_period)
        else:
            terminated_count = len(terminated)

        probation = [e for e in active if e.get('contract_type') == 'PROBATION']
        by_dept_map: dict[str, int] = defaultdict(int)
        for e in active:
            label = (e.get('department') or '').strip() or 'Chưa phân phòng'
            by_dept_map[label] += 1
        by_department = [
            {'department': name, 'count': count}
            for name, count in sorted(by_dept_map.items(), key=lambda x: (-x[1], x[0].casefold()))
        ]
        dept_names = { (e.get('department') or '').strip() for e in active if (e.get('department') or '').strip() }

        return {
            'active': len(active),
            'departments': len(dept_names),
            'probation': len(probation),
            'terminated': terminated_count,
            'by_department': by_department,
        }

    @staticmethod
    def _name_key(name: str | None) -> str:
        return ' '.join((name or '').split()).casefold()

    @classmethod
    def _login_aliases_for_roster(cls, ky_thuat_ids: set[int]) -> dict[int, int]:
        """Tài khoản đăng nhập trùng họ tên → hồ sơ Kỹ thuật có mã NV.

        Phân công (Sửa chữa, Lịch công tác) có thể ghi trên tài khoản Quản trị
        không mã NV. Tổng quan vẫn tính người đó theo hồ sơ nhân viên cùng tên.
        """
        from app.models import User

        if not ky_thuat_ids:
            return {}
        by_name: dict[str, list[int]] = defaultdict(list)
        for row in User.objects.filter(id__in=ky_thuat_ids).values('id', 'full_name'):
            key = cls._name_key(row.get('full_name'))
            if key:
                by_name[key].append(row['id'])
        unique = {key: ids[0] for key, ids in by_name.items() if len(ids) == 1}
        if not unique:
            return {}
        aliases: dict[int, int] = {}
        for row in User.objects.exclude(id__in=ky_thuat_ids).values('id', 'full_name'):
            target = unique.get(cls._name_key(row.get('full_name')))
            if target:
                aliases[row['id']] = target
        return aliases

    @classmethod
    def _ky_thuat_roster(cls, employees: list[dict]) -> dict[int, dict]:
        roster = {}
        for e in employees:
            if not _is_ky_thuat(e.get('department')):
                continue
            if e.get('status') != 'active' or e.get('is_terminated'):
                continue
            roster[e['id']] = {
                'user_id': e['id'],
                'full_name': e.get('full_name') or e.get('username') or f"User {e['id']}",
            }
        return roster

    @classmethod
    def _timesheet_employee_ids(cls, employees: list[dict]) -> set[int]:
        return {
            e['id'] for e in employees
            if e.get('status') == 'active'
            and not e.get('is_terminated')
            and _is_timesheet_dept(e.get('department'))
        }

    # ── Leave ─────────────────────────────────────────────────────────────────

    @classmethod
    def _load_leave_by_day(
        cls,
        day_start: date,
        day_end: date,
        ky_thuat_ids: set[int] | None = None,
    ) -> dict[date, dict[int, str]]:
        """
        Trả về {day: {user_id: leave_type}}.
        Nguồn: LeaveRequest APPROVED + Timesheet LEAVE / nửa ngày LEAVE_SYNC.
        """
        from app.models import LeaveRequest, Timesheet

        result: dict[date, dict[int, str]] = defaultdict(dict)

        leave_qs = LeaveRequest.objects.filter(
            status=LeaveRequest.Status.APPROVED,
            start_date__lte=day_end,
            end_date__gte=day_start,
        ).values('employee_id', 'start_date', 'end_date', 'leave_type')
        if ky_thuat_ids is not None:
            leave_qs = leave_qs.filter(employee_id__in=ky_thuat_ids)

        for row in leave_qs:
            uid = row['employee_id']
            leave_type = row['leave_type'] or 'FULL_DAY'
            cur = max(row['start_date'], day_start)
            last = min(row['end_date'], day_end)
            while cur <= last:
                result[cur][uid] = leave_type
                cur += timedelta(days=1)

        month_keys = set()
        cur = date(day_start.year, day_start.month, 1)
        while cur <= day_end:
            month_keys.add((cur.year, cur.month))
            if cur.month == 12:
                cur = date(cur.year + 1, 1, 1)
            else:
                cur = date(cur.year, cur.month + 1, 1)

        month_q = Q()
        for y, m in month_keys:
            month_q |= Q(year=y, month=m)

        ts_qs = Timesheet.objects.filter(month_q).filter(
            status__in=list(LEAVE_TIMESHEET_STATUSES),
        )
        if ky_thuat_ids is not None:
            ts_qs = ts_qs.filter(employee_id__in=ky_thuat_ids)

        for row in ts_qs.values('employee_id', 'year', 'month', 'day', 'status'):
            try:
                d = date(row['year'], row['month'], row['day'])
            except ValueError:
                continue
            if d < day_start or d > day_end:
                continue
            uid = row['employee_id']
            if uid in result[d]:
                continue
            status = row['status']
            if status == 'LEAVE':
                result[d][uid] = 'FULL_DAY'
            elif status == 'MORNING':
                result[d][uid] = 'MORNING'
            elif status == 'AFTERNOON':
                result[d][uid] = 'AFTERNOON'

        return result

    # ── Attendance ────────────────────────────────────────────────────────────

    @classmethod
    def _empty_attendance(cls) -> dict:
        return {
            'present': 0,
            'leave_morning': 0,   # Nghỉ phép (S) — nửa sáng
            'leave_afternoon': 0, # Nghỉ phép (C) — nửa chiều
            'leave': 0,           # Nghỉ phép cả ngày
        }

    @classmethod
    def _count_attendance_row(cls, status: str | None, source: str | None, bucket: dict) -> None:
        """
        Phân loại 1 dòng timesheet:
          MORNING  → Nghỉ phép (S)
          AFTERNOON → Nghỉ phép (C)
          LEAVE    → Nghỉ phép (cả ngày)
          FULL     → Đi làm
        S/C trên bảng công = nghỉ nửa buổi (MANUAL hoặc LEAVE_SYNC đều tính).
        """
        if status == 'MORNING':
            bucket['leave_morning'] += 1
        elif status == 'AFTERNOON':
            bucket['leave_afternoon'] += 1
        elif status == 'LEAVE':
            bucket['leave'] += 1
        elif status in PRESENT_TIMESHEET:
            bucket['present'] += 1

    @classmethod
    def _attendance_for_day(cls, day: date, employee_ids: set[int]) -> dict:
        from app.models import Timesheet

        counts = cls._empty_attendance()
        if not employee_ids:
            return counts

        rows = Timesheet.objects.filter(
            year=day.year, month=day.month, day=day.day,
            employee_id__in=employee_ids,
        ).values_list('status', 'source')
        for status, source in rows:
            cls._count_attendance_row(status, source, counts)
        return counts

    @classmethod
    def _attendance_month_series(cls, year: int, month: int, employee_ids: set[int]) -> dict[date, dict]:
        from app.models import Timesheet

        month_start, month_end = _month_bounds(year, month)
        series = {d: cls._empty_attendance() for d in _iter_days(month_start, month_end)}
        if not employee_ids:
            return series

        rows = Timesheet.objects.filter(
            year=year, month=month, employee_id__in=employee_ids,
        ).values('day', 'status', 'source')
        for row in rows:
            try:
                d = date(year, month, row['day'])
            except ValueError:
                continue
            bucket = series.get(d)
            if not bucket:
                continue
            cls._count_attendance_row(row['status'], row['source'], bucket)
        return series

    # ── On-site (lịch công tác) ───────────────────────────────────────────────

    @classmethod
    def _collect_onsite_map(
        cls,
        day_start: date,
        day_end: date,
        ky_thuat_ids: set[int],
    ) -> dict[date, dict[int, list[dict]]]:
        """
        {day: {user_id: [{building, status, is_office_location}, ...]}}
        Nguồn khớp Lịch công tác; chỉ NV phòng Kỹ thuật.
        """
        from app.models import (
            PersonnelTask, UserBuildingAssignment,
            ConstructionWork, ConstructionWorkAssignment,
            Repair,
        )

        result: dict[date, dict[int, list[dict]]] = defaultdict(lambda: defaultdict(list))
        if not ky_thuat_ids:
            return result

        aliases = cls._login_aliases_for_roster(ky_thuat_ids)
        tracked_ids = set(ky_thuat_ids) | set(aliases)

        def _roster_user_id(uid) -> int | None:
            try:
                uid = int(uid)
            except (TypeError, ValueError):
                return None
            if uid in ky_thuat_ids:
                return uid
            return aliases.get(uid)

        def _roster_ids(raw_ids) -> list[int]:
            out: list[int] = []
            seen: set[int] = set()
            for uid in raw_ids or []:
                canon = _roster_user_id(uid)
                if canon is None or canon in seen:
                    continue
                seen.add(canon)
                out.append(canon)
            return out

        pad_start = timezone.make_aware(
            datetime.combine(day_start - timedelta(days=1), time(0, 0)),
            timezone.get_current_timezone(),
        )
        pad_end = timezone.make_aware(
            datetime.combine(day_end + timedelta(days=1), time(23, 59, 59)),
            timezone.get_current_timezone(),
        )

        # 1) PersonnelTask
        # Sự cố: chỉ PT gắn phiếu Incident (khớp Lịch công tác). Orphan/test
        # work_type=incident không có incident_id không được đếm vào Ngoài CT.
        pt_list = list(
            PersonnelTask.objects
            .filter(from_execution_plan=False)
            .exclude(status__in=['cancelled', 'deleted', 'inactive', 'paused'])
            .exclude(work_type='incident', incident_id__isnull=True)
            .filter(execution_date__isnull=False)
            .filter(
                Q(execution_date__lte=pad_end)
                & (Q(end_date__isnull=True) | Q(end_date__gte=pad_start))
            )
            .select_related('building')
        )
        pt_ids = [t.id for t in pt_list]
        assign_map: dict[int, list[int]] = defaultdict(list)
        if pt_ids:
            for task_id, user_id in UserBuildingAssignment.objects.filter(
                personnel_task_id__in=pt_ids,
                user_id__in=tracked_ids,
            ).values_list('personnel_task_id', 'user_id'):
                canon = _roster_user_id(user_id)
                if canon is not None:
                    assign_map[task_id].append(canon)

        from app.services.personnel_task_daily_staffing import load_daily_user_ids_by_task_date
        daily_by_task = load_daily_user_ids_by_task_date(pt_ids)

        for task in pt_list:
            building_name = ''
            if task.building_id and getattr(task, 'building', None):
                building_name = (task.building.name or '').strip()
            pool_ids = _roster_ids(assign_map.get(task.id, []))
            day_map = daily_by_task.get(task.id) or {}
            has_daily = bool(day_map)
            if not pool_ids and not has_daily:
                continue
            for day in _iter_days(day_start, day_end):
                if not _date_in_span(
                    day, task.execution_date, task.end_date or task.execution_date,
                    task.excluded_dates, skip_excluded=True,
                ):
                    continue
                if has_daily:
                    emp_ids = _roster_ids(day_map.get(day.isoformat(), set()))
                else:
                    emp_ids = pool_ids
                if not emp_ids:
                    continue
                is_ot = _day_marked_ot(day, task.overtime_dates, task.overtime_date_notes)
                for uid in emp_ids:
                    _add_assignment(result, day, uid, building_name, task.status, is_ot=is_ot)

        # 2) ConstructionWork
        cw_list = list(
            ConstructionWork.objects.exclude(status__in=['cancelled', 'paused']).filter(
                Q(start_date__isnull=False)
                & Q(start_date__lte=pad_end)
                & (Q(end_date__isnull=True) | Q(end_date__gte=pad_start))
            )
        )
        cw_ids = [cw.id for cw in cw_list]
        cw_assign: dict[int, list[int]] = defaultdict(list)
        if cw_ids:
            for cw_id, user_id in ConstructionWorkAssignment.objects.filter(
                construction_work_id__in=cw_ids,
                user_id__in=tracked_ids,
            ).values_list('construction_work_id', 'user_id'):
                canon = _roster_user_id(user_id)
                if canon is not None:
                    cw_assign[cw_id].append(canon)

        from app.services.construction_work_daily_staffing import load_daily_user_ids_by_work_date
        daily_by_cw = load_daily_user_ids_by_work_date(cw_ids)

        for cw in cw_list:
            emp_ids = _extract_user_ids(cw.employee_ids)
            for uid in cw_assign.get(cw.id, []):
                if uid not in emp_ids:
                    emp_ids.append(uid)
            if cw.employee_id and cw.employee_id not in emp_ids:
                emp_ids.append(cw.employee_id)
            emp_ids = _roster_ids(emp_ids)
            day_map = daily_by_cw.get(cw.id) or {}
            has_daily = bool(day_map)
            if not emp_ids and not has_daily:
                continue
            building_name = (cw.building_name or '').strip() or 'Công trình'
            for day in _iter_days(day_start, day_end):
                if not _date_in_span(
                    day, cw.start_date, cw.end_date or cw.start_date,
                    getattr(cw, 'excluded_dates', None), skip_excluded=True,
                ):
                    continue
                if has_daily:
                    day_emps = _roster_ids(day_map.get(day.isoformat(), set()))
                else:
                    day_emps = emp_ids
                if not day_emps:
                    continue
                is_ot = _day_marked_ot(day, cw.overtime_dates, cw.overtime_date_notes)
                for uid in day_emps:
                    _add_assignment(result, day, uid, building_name, cw.status, is_ot=is_ot)

        # 3) Repair at_site — khớp Lịch: ưu tiên RepairDailyStaffing theo ngày;
        # fallback assigned_to_ids khi chưa có lưới ngày.
        repair_qs = list(
            Repair.objects.filter(repair_location='at_site').exclude(
                status__in=['cancelled', 'paused'],
            ).filter(
                Q(receive_date__isnull=False)
                & Q(receive_date__lte=pad_end)
                & (
                    Q(actual_return_date__isnull=True, expected_return_date__isnull=True)
                    | Q(actual_return_date__gte=pad_start)
                    | Q(expected_return_date__gte=pad_start)
                )
            ).select_related('equipment', 'equipment__building')
        )
        repair_ids = [r.id for r in repair_qs]
        from app.services.repair_daily_staffing import load_daily_user_ids_by_repair_date
        daily_by_repair = load_daily_user_ids_by_repair_date(repair_ids)

        for repair in repair_qs:
            pool_ids = _roster_ids(_extract_user_ids(repair.assigned_to_ids))
            day_map = daily_by_repair.get(repair.id) or {}
            has_daily = bool(day_map)
            if not pool_ids and not has_daily:
                continue
            building_name = _repair_building_name(repair) or 'Công trình'
            range_end = (
                repair.actual_return_date
                or repair.expected_return_date
                or repair.receive_date
            )
            for day in _iter_days(day_start, day_end):
                if not _date_in_span(
                    day, repair.receive_date, range_end,
                    getattr(repair, 'excluded_dates', None),
                    skip_excluded=True,
                ):
                    continue
                if has_daily:
                    emp_ids = _roster_ids(day_map.get(day.isoformat(), set()))
                else:
                    emp_ids = pool_ids
                if not emp_ids:
                    continue
                is_ot = _day_marked_ot(
                    day,
                    getattr(repair, 'overtime_dates', None),
                    getattr(repair, 'overtime_date_notes', None),
                )
                for uid in emp_ids:
                    _add_assignment(result, day, uid, building_name, repair.status, is_ot=is_ot)

        # 4) Project daily staffing — khớp Lịch công tác (work_schedule_project):
        # status lấy từ *dự án* (không phải task). Task có thể đã completed trong khi
        # project vẫn in_progress và NV vẫn hiện trên lịch hôm nay.
        try:
            from app.services.project_schema import project_daily_staffing_table_ready
            if project_daily_staffing_table_ready():
                from app.models import ProjectTaskDailyStaffing
                from app.services.work_schedule_project import EXCLUDED_PROJECT_STATUSES

                staffing = ProjectTaskDailyStaffing.objects.filter(
                    work_date__gte=day_start,
                    work_date__lte=day_end,
                    user_id__in=tracked_ids,
                ).exclude(
                    task__project__status__in=list(EXCLUDED_PROJECT_STATUSES),
                ).select_related('task', 'task__project', 'task__project__building')
                for row in staffing.iterator(chunk_size=500):
                    task = row.task
                    canon = _roster_user_id(row.user_id)
                    if not task or not row.work_date or canon is None:
                        continue
                    day_str = row.work_date.isoformat()
                    if day_str in _normalize_date_set(getattr(task, 'excluded_dates', None)):
                        continue
                    building_name = ''
                    project = getattr(task, 'project', None)
                    if project is not None:
                        building = getattr(project, 'building', None)
                        if building is not None:
                            building_name = (building.name or '').strip()
                        if not building_name:
                            building_name = (getattr(project, 'name', None) or '').strip()
                    # Giống build_work_schedule_project_entries: dùng project.status
                    site_status = (
                        getattr(project, 'status', None)
                        if project is not None
                        else getattr(task, 'status', None)
                    )
                    is_ot = _day_marked_ot(
                        row.work_date,
                        getattr(task, 'overtime_dates', None),
                        getattr(task, 'overtime_date_notes', None),
                    )
                    _add_assignment(
                        result, row.work_date, canon,
                        building_name or 'Dự án', site_status,
                        is_ot=is_ot,
                    )
        except Exception:
            logger.exception('[HROverview] project staffing on-site failed')

        return result

    @classmethod
    def _classify_assignments(cls, assignments: list[dict], *, include_completed: bool = False) -> dict:
        """
        Phân loại lịch trong ngày của 1 NV:
          - active_buildings: còn ngoài CT (chưa hoàn thành) — hoặc cả đã xong nếu include_completed
          - ot_buildings: gắn OT trong ngày
        """
        active_buildings: set[str] = set()
        ot_buildings: set[str] = set()
        for item in assignments or []:
            building = (item.get('building') or '').strip() or 'Công trình'
            status = item.get('status')
            if include_completed:
                countable = _is_historical_site_status(status)
            else:
                countable = _is_active_site_status(status)
            if countable:
                active_buildings.add(building)
            if item.get('is_ot'):
                ot_buildings.add(building)
        return {
            'active_buildings': active_buildings,
            'ot_buildings': ot_buildings,
        }

    @classmethod
    def _load_ot_buildings_from_records(cls, day: date, ky_ids: set[int]) -> dict[int, set[str]]:
        """OT đã sync vào OvertimeRecord."""
        from app.models import OvertimeRecord

        result: dict[int, set[str]] = defaultdict(set)
        if not ky_ids:
            return result
        for row in OvertimeRecord.objects.filter(
            work_date=day, employee_id__in=ky_ids,
        ).values('employee_id', 'building_name'):
            building = (row.get('building_name') or '').strip() or 'Công trình'
            result[row['employee_id']].add(building)
        return result

    @classmethod
    def _build_onsite_list(cls, roster: dict[int, dict], by_user_buildings: dict[int, set[str]]) -> list[dict]:
        by_building: dict[str, list[tuple[int, str]]] = defaultdict(list)
        for uid, buildings in by_user_buildings.items():
            if uid not in roster:
                continue
            name = roster[uid]['full_name']
            for building in sorted(buildings or ['Công trình'], key=lambda s: s.casefold()):
                by_building[building].append((uid, name))

        on_site_list = []
        for building in sorted(by_building.keys(), key=lambda s: s.casefold()):
            people = sorted(by_building[building], key=lambda x: x[1].casefold())
            seen_uids: set[int] = set()
            unique_people = []
            for uid, name in people:
                if uid in seen_uids:
                    continue
                seen_uids.add(uid)
                unique_people.append((uid, name))
            on_site_list.append({
                'building': building,
                'full_name': ', '.join(name for _, name in unique_people),
                'user_ids': [uid for uid, _ in unique_people],
                'employees': [
                    {'user_id': uid, 'full_name': name}
                    for uid, name in unique_people
                ],
            })
        return on_site_list

    # ── Ky thuật block ────────────────────────────────────────────────────────

    @classmethod
    def _build_ky_thuat_day(
        cls,
        roster: dict[int, dict],
        onsite_day: dict[int, list[dict]],
        leave_day: dict[int, str],
        include_lists: bool = True,
        *,
        day: date | None = None,
        after_hours: bool | None = None,
    ) -> dict:
        total_ids = set(roster.keys())
        on_leave_ids = set(leave_day.keys()) & total_ids

        if after_hours is None:
            after_hours = bool(day and _is_after_business_hours(day))

        # Ngày quá khứ: đếm theo lịch đã gắn (kể cả đã hoàn thành) — khớp Lịch công tác
        include_completed = _is_past_overview_day(day)

        on_site_ids: set[int] = set()
        active_by_user: dict[int, set[str]] = {}
        ot_by_user: dict[int, set[str]] = {}

        for uid, assignments in (onsite_day or {}).items():
            if uid not in total_ids:
                continue
            classified = cls._classify_assignments(
                assignments, include_completed=include_completed,
            )
            if classified['active_buildings']:
                on_site_ids.add(uid)
                active_by_user[uid] = classified['active_buildings']
            if classified['ot_buildings']:
                ot_by_user[uid] = set(classified['ot_buildings'])

        # Bổ sung OT từ bảng OvertimeRecord (đã sync từ Lịch công tác)
        if day is not None:
            for uid, buildings in cls._load_ot_buildings_from_records(day, total_ids).items():
                ot_by_user.setdefault(uid, set()).update(buildings)

        if after_hours:
            # Sau 17h: Ngoài CT chỉ còn NV gắn OT
            on_site_ids = set(ot_by_user.keys()) & total_ids
            active_by_user = {uid: buildings for uid, buildings in ot_by_user.items() if uid in on_site_ids}
            at_office_ids: set[int] = set()
            at_office_count = 0
        else:
            away_ids = on_site_ids | on_leave_ids
            at_office_ids = total_ids - away_ids
            at_office_count = len(at_office_ids)

        payload = {
            'total': len(total_ids),
            'on_site': len(on_site_ids),
            'on_leave': len(on_leave_ids),
            'at_office': at_office_count,
            'after_hours': after_hours,
            'business_hour_end': _get_business_hour_end().strftime('%H:%M'),
        }
        if include_lists:
            payload['on_site_list'] = cls._build_onsite_list(roster, active_by_user)
            payload['on_leave_list'] = [
                {
                    'user_id': uid,
                    'full_name': roster[uid]['full_name'],
                    'leave_type': leave_day.get(uid) or 'FULL_DAY',
                }
                for uid in sorted(on_leave_ids, key=lambda i: roster[i]['full_name'].casefold())
            ]
            if after_hours:
                payload['at_office_list'] = []
                payload['office_message'] = 'Hết giờ làm việc'
                payload['on_site_empty_text'] = 'Không có nhân sự thực hiện ngoài công trình'
            else:
                payload['at_office_list'] = [
                    {
                        'user_id': uid,
                        'full_name': roster[uid]['full_name'],
                    }
                    for uid in sorted(at_office_ids, key=lambda i: roster[i]['full_name'].casefold())
                ]
                payload['office_message'] = None
                payload['on_site_empty_text'] = None
        return payload

    # ── Public API ────────────────────────────────────────────────────────────

    @classmethod
    def build_day(cls, target: date | None = None) -> dict:
        day = target or timezone.localdate()
        employees = cls._load_employees()
        roster = cls._ky_thuat_roster(employees)
        ky_ids = set(roster.keys())
        ts_ids = cls._timesheet_employee_ids(employees)

        leave_map = cls._load_leave_by_day(day, day, ky_thuat_ids=ky_ids)
        onsite_map = cls._collect_onsite_map(day, day, ky_ids)

        return {
            'mode': 'day',
            'date': day.isoformat(),
            'year': day.year,
            'month': day.month,
            'workforce': cls._workforce_snapshot(employees),
            'attendance': cls._attendance_for_day(day, ts_ids),
            'ky_thuat': cls._build_ky_thuat_day(
                roster,
                onsite_map.get(day, {}),
                leave_map.get(day, {}),
                include_lists=True,
                day=day,
            ),
            'averages': None,
            'daily_series': None,
        }

    @classmethod
    def build_month(cls, year: int, month: int) -> dict:
        month_start, month_end = _month_bounds(year, month)
        employees = cls._load_employees()
        roster = cls._ky_thuat_roster(employees)
        ky_ids = set(roster.keys())
        ts_ids = cls._timesheet_employee_ids(employees)

        leave_map = cls._load_leave_by_day(month_start, month_end, ky_thuat_ids=ky_ids)
        onsite_map = cls._collect_onsite_map(month_start, month_end, ky_ids)
        attendance_series = cls._attendance_month_series(year, month, ts_ids)

        daily_series = []
        sum_on_site = sum_on_leave = sum_at_office = 0
        sum_present = sum_leave_morning = sum_leave_afternoon = sum_leave = 0
        day_count = 0

        for day in _iter_days(month_start, month_end):
            kt = cls._build_ky_thuat_day(
                roster,
                onsite_map.get(day, {}),
                leave_map.get(day, {}),
                include_lists=False,
                day=day,
            )
            att = attendance_series.get(day) or cls._empty_attendance()
            daily_series.append({
                'date': day.isoformat(),
                'day': day.day,
                'ky_thuat': kt,
                'attendance': att,
            })
            sum_on_site += kt['on_site']
            sum_on_leave += kt['on_leave']
            sum_at_office += kt['at_office']
            sum_present += att['present']
            sum_leave_morning += att['leave_morning']
            sum_leave_afternoon += att['leave_afternoon']
            sum_leave += att['leave']
            day_count += 1

        n = max(day_count, 1)
        averages = {
            'ky_thuat': {
                'total': len(roster),
                'on_site': round(sum_on_site / n, 1),
                'on_leave': round(sum_on_leave / n, 1),
                'at_office': round(sum_at_office / n, 1),
            },
            'attendance': {
                'present': round(sum_present / n, 1),
                'leave_morning': round(sum_leave_morning / n, 1),
                'leave_afternoon': round(sum_leave_afternoon / n, 1),
                'leave': round(sum_leave / n, 1),
            },
        }

        # Snapshot KT hôm nay trong tháng (hoặc ngày cuối tháng nếu tháng quá khứ) cho panel chính
        today = timezone.localdate()
        if month_start <= today <= month_end:
            focus = today
        else:
            focus = month_end
        focus_kt = cls._build_ky_thuat_day(
            roster,
            onsite_map.get(focus, {}),
            leave_map.get(focus, {}),
            include_lists=True,
            day=focus,
        )

        return {
            'mode': 'month',
            'date': focus.isoformat(),
            'year': year,
            'month': month,
            'workforce': cls._workforce_snapshot(employees, month_start, month_end),
            'attendance': averages['attendance'],
            'ky_thuat': {
                **averages['ky_thuat'],
                'on_site_list': focus_kt.get('on_site_list', []),
                'on_leave_list': focus_kt.get('on_leave_list', []),
                'at_office_list': focus_kt.get('at_office_list', []),
                'after_hours': focus_kt.get('after_hours', False),
                'office_message': focus_kt.get('office_message'),
                'on_site_empty_text': focus_kt.get('on_site_empty_text'),
                'business_hour_end': focus_kt.get('business_hour_end'),
                'focus_date': focus.isoformat(),
                'focus': {
                    'on_site': focus_kt['on_site'],
                    'on_leave': focus_kt['on_leave'],
                    'at_office': focus_kt['at_office'],
                },
            },
            'averages': averages,
            'daily_series': daily_series,
        }
