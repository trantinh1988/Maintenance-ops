"""
HR Overview — tổng hợp KPI Nhân sự / Chấm công / phân bổ Phòng Kỹ thuật.

Công thức Kỹ thuật (theo ngày):
  OnSite   = distinct user_id có lịch công tác trong ngày
  OnLeave  = distinct user_id nghỉ phép trong ngày
  AtOffice = |Total| − |OnSite ∪ OnLeave|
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

HALF_LEAVE_TIMESHEET = frozenset({'MORNING', 'AFTERNOON'})
PRESENT_TIMESHEET = frozenset({'FULL', 'MORNING', 'AFTERNOON'})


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


class HROverviewService:
    """Tổng hợp dữ liệu trang Tổng quan Nhân sự."""

    # ── Workforce ─────────────────────────────────────────────────────────────

    @classmethod
    def _load_employees(cls):
        from app.models import User
        from app.constants import UserRole

        rows = list(
            User.objects.filter(role=UserRole.TECHNICIAN).values(
                'id', 'full_name', 'username', 'department',
                'status', 'is_terminated', 'contract_type', 'termination_date',
            )
        )
        return rows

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
            Q(status='LEAVE') | Q(status__in=list(HALF_LEAVE_TIMESHEET), source='LEAVE_SYNC')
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
    def _attendance_for_day(cls, day: date, employee_ids: set[int]) -> dict:
        from app.models import Timesheet

        if not employee_ids:
            return {'present': 0, 'leave': 0, 'absent': 0, 'holiday': 0}

        counts = {'present': 0, 'leave': 0, 'absent': 0, 'holiday': 0}
        rows = Timesheet.objects.filter(
            year=day.year, month=day.month, day=day.day,
            employee_id__in=employee_ids,
        ).values_list('status', flat=True)
        for status in rows:
            if status in PRESENT_TIMESHEET:
                # Nửa ngày LEAVE_SYNC vẫn thuộc leave — tách bên dưới nếu cần
                counts['present'] += 1
            elif status == 'LEAVE':
                counts['leave'] += 1
            elif status == 'ABSENT':
                counts['absent'] += 1
            elif status == 'HOLIDAY':
                counts['holiday'] += 1

        # Điều chỉnh: ô MORNING/AFTERNOON source LEAVE_SYNC không tính present
        half_leave = Timesheet.objects.filter(
            year=day.year, month=day.month, day=day.day,
            employee_id__in=employee_ids,
            status__in=list(HALF_LEAVE_TIMESHEET),
            source='LEAVE_SYNC',
        ).count()
        if half_leave:
            counts['present'] = max(0, counts['present'] - half_leave)
            counts['leave'] += half_leave

        return counts

    @classmethod
    def _attendance_month_series(cls, year: int, month: int, employee_ids: set[int]) -> dict[date, dict]:
        from app.models import Timesheet

        month_start, month_end = _month_bounds(year, month)
        series = {d: {'present': 0, 'leave': 0, 'absent': 0, 'holiday': 0} for d in _iter_days(month_start, month_end)}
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
            status = row['status']
            source = row['source']
            if status == 'LEAVE' or (status in HALF_LEAVE_TIMESHEET and source == 'LEAVE_SYNC'):
                bucket['leave'] += 1
            elif status in PRESENT_TIMESHEET:
                bucket['present'] += 1
            elif status == 'ABSENT':
                bucket['absent'] += 1
            elif status == 'HOLIDAY':
                bucket['holiday'] += 1
        return series

    # ── On-site (lịch công tác) ───────────────────────────────────────────────

    @classmethod
    def _collect_onsite_map(
        cls,
        day_start: date,
        day_end: date,
        ky_thuat_ids: set[int],
    ) -> dict[date, dict[int, set[str]]]:
        """
        {day: {user_id: {building_name, ...}}}
        Chỉ giữ user thuộc phòng Kỹ thuật.
        """
        from app.models import (
            PersonnelTask, UserBuildingAssignment,
            ConstructionWork, ConstructionWorkAssignment,
            Repair,
        )

        result: dict[date, dict[int, set[str]]] = defaultdict(lambda: defaultdict(set))
        if not ky_thuat_ids:
            return result

        # Nới khoảng datetime để tránh lệch timezone; lọc chính xác theo ngày trong Python.
        pad_start = timezone.make_aware(
            datetime.combine(day_start - timedelta(days=1), time(0, 0)),
            timezone.get_current_timezone(),
        )
        pad_end = timezone.make_aware(
            datetime.combine(day_end + timedelta(days=1), time(23, 59, 59)),
            timezone.get_current_timezone(),
        )

        # 1) PersonnelTask
        pt_qs = (
            PersonnelTask.objects
            .filter(from_execution_plan=False)
            .exclude(status__in=['cancelled', 'deleted', 'inactive', 'paused'])
            .filter(execution_date__isnull=False)
            .filter(
                Q(execution_date__lte=pad_end)
                & (Q(end_date__isnull=True) | Q(end_date__gte=pad_start))
            )
            .select_related('building')
        )
        pt_list = list(pt_qs)
        pt_ids = [t.id for t in pt_list]
        assign_map: dict[int, list[int]] = defaultdict(list)
        if pt_ids:
            # Khớp serializer Lịch công tác: lấy mọi assignment (không lọc status).
            for task_id, user_id in UserBuildingAssignment.objects.filter(
                personnel_task_id__in=pt_ids,
                user_id__in=ky_thuat_ids,
            ).values_list('personnel_task_id', 'user_id'):
                assign_map[task_id].append(user_id)

        for task in pt_list:
            building_name = ''
            if task.building_id and getattr(task, 'building', None):
                building_name = (task.building.name or '').strip()
            emp_ids = list(assign_map.get(task.id, []))
            # Cột Nhân viên trên lịch chỉ lấy assignments — không cộng leader.
            emp_ids = [uid for uid in emp_ids if uid in ky_thuat_ids]
            if not emp_ids:
                continue
            for day in _iter_days(day_start, day_end):
                # Không đếm ngày Tạm ngưng (excluded_dates)
                if not _date_in_span(
                    day, task.execution_date, task.end_date or task.execution_date,
                    task.excluded_dates, skip_excluded=True,
                ):
                    continue
                for uid in emp_ids:
                    result[day][uid].add(building_name or 'Công trình')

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
                user_id__in=ky_thuat_ids,
            ).values_list('construction_work_id', 'user_id'):
                cw_assign[cw_id].append(user_id)

        for cw in cw_list:
            # Gộp employee_ids + bảng assignments + employee — khớp cột Nhân viên trên lịch
            emp_ids = _extract_user_ids(cw.employee_ids)
            for uid in cw_assign.get(cw.id, []):
                if uid not in emp_ids:
                    emp_ids.append(uid)
            if cw.employee_id and cw.employee_id not in emp_ids:
                emp_ids.append(cw.employee_id)
            emp_ids = [uid for uid in emp_ids if uid in ky_thuat_ids]
            if not emp_ids:
                continue
            building_name = (cw.building_name or '').strip() or 'Công trình'
            for day in _iter_days(day_start, day_end):
                if not _date_in_span(
                    day, cw.start_date, cw.end_date or cw.start_date,
                    getattr(cw, 'excluded_dates', None), skip_excluded=True,
                ):
                    continue
                for uid in emp_ids:
                    result[day][uid].add(building_name)

        # 3) Repair at_site
        repair_qs = Repair.objects.filter(repair_location='at_site').exclude(
            status__in=['cancelled', 'paused'],
        ).filter(
            Q(receive_date__isnull=False)
            & Q(receive_date__lte=pad_end)
            & (Q(actual_return_date__isnull=True) | Q(actual_return_date__gte=pad_start))
        ).select_related('equipment', 'equipment__building')

        for repair in repair_qs.iterator(chunk_size=200):
            emp_ids = [uid for uid in _extract_user_ids(repair.assigned_to_ids) if uid in ky_thuat_ids]
            if not emp_ids:
                continue
            building_name = _repair_building_name(repair) or 'Công trình'
            for day in _iter_days(day_start, day_end):
                if not _date_in_span(
                    day, repair.receive_date,
                    repair.actual_return_date or repair.receive_date,
                    getattr(repair, 'excluded_dates', None),
                    skip_excluded=True,
                ):
                    continue
                for uid in emp_ids:
                    result[day][uid].add(building_name)

        # 4) Project daily staffing — bỏ ngày Tạm ngưng (excluded_dates)
        try:
            from app.services.project_schema import project_daily_staffing_table_ready
            if project_daily_staffing_table_ready():
                from app.models import ProjectTaskDailyStaffing
                staffing = ProjectTaskDailyStaffing.objects.filter(
                    work_date__gte=day_start,
                    work_date__lte=day_end,
                    user_id__in=ky_thuat_ids,
                ).select_related('task', 'task__project', 'task__project__building')
                for row in staffing.iterator(chunk_size=500):
                    task = row.task
                    if not task or not row.work_date or not row.user_id:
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
                    result[row.work_date][row.user_id].add(building_name or 'Dự án')
        except Exception:
            logger.exception('[HROverview] project staffing on-site failed')

        return result

    # ── Ky thuật block ────────────────────────────────────────────────────────

    @classmethod
    def _build_ky_thuat_day(
        cls,
        roster: dict[int, dict],
        onsite_day: dict[int, set[str]],
        leave_day: dict[int, str],
        include_lists: bool = True,
    ) -> dict:
        total_ids = set(roster.keys())
        on_site_ids = set(onsite_day.keys()) & total_ids
        on_leave_ids = set(leave_day.keys()) & total_ids
        away_ids = on_site_ids | on_leave_ids
        at_office = len(total_ids) - len(away_ids)

        payload = {
            'total': len(total_ids),
            'on_site': len(on_site_ids),
            'on_leave': len(on_leave_ids),
            'at_office': max(0, at_office),
        }
        if include_lists:
            # Gộp theo công trình: nhiều NV cùng CT → 1 dòng
            by_building: dict[str, list[tuple[int, str]]] = defaultdict(list)
            for uid in on_site_ids:
                name = roster[uid]['full_name']
                buildings = [b for b in onsite_day.get(uid, set()) if b] or ['Công trình']
                for building in buildings:
                    by_building[building].append((uid, name))

            on_site_list = []
            for building in sorted(by_building.keys(), key=lambda s: s.casefold()):
                people = sorted(by_building[building], key=lambda x: x[1].casefold())
                # Một người có thể bị add trùng nếu dữ liệu lặp
                seen_uids: set[int] = set()
                unique_people = []
                for uid, name in people:
                    if uid in seen_uids:
                        continue
                    seen_uids.add(uid)
                    unique_people.append((uid, name))
                names = [name for _, name in unique_people]
                on_site_list.append({
                    'building': building,
                    'full_name': ', '.join(names),
                    'user_ids': [uid for uid, _ in unique_people],
                    'employees': [
                        {'user_id': uid, 'full_name': name}
                        for uid, name in unique_people
                    ],
                })

            on_leave_list = []
            for uid in sorted(on_leave_ids, key=lambda i: roster[i]['full_name'].casefold()):
                on_leave_list.append({
                    'user_id': uid,
                    'full_name': roster[uid]['full_name'],
                    'leave_type': leave_day.get(uid) or 'FULL_DAY',
                })

            # Văn phòng = Tổng − (Ngoài CT ∪ Nghỉ phép)
            at_office_ids = total_ids - away_ids
            at_office_list = [
                {
                    'user_id': uid,
                    'full_name': roster[uid]['full_name'],
                }
                for uid in sorted(at_office_ids, key=lambda i: roster[i]['full_name'].casefold())
            ]

            payload['on_site_list'] = on_site_list
            payload['on_leave_list'] = on_leave_list
            payload['at_office_list'] = at_office_list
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
        sum_present = sum_leave = sum_absent = sum_holiday = 0
        day_count = 0

        for day in _iter_days(month_start, month_end):
            kt = cls._build_ky_thuat_day(
                roster,
                onsite_map.get(day, {}),
                leave_map.get(day, {}),
                include_lists=False,
            )
            att = attendance_series.get(day) or {'present': 0, 'leave': 0, 'absent': 0, 'holiday': 0}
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
            sum_leave += att['leave']
            sum_absent += att['absent']
            sum_holiday += att['holiday']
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
                'leave': round(sum_leave / n, 1),
                'absent': round(sum_absent / n, 1),
                'holiday': round(sum_holiday / n, 1),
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
