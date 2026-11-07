"""
HR Services – Logic nghiệp vụ cho module Quản lý Nhân sự.

Gồm 3 service chính:
  1. TimesheetInitService  – Khởi tạo bảng chấm công đầu tháng
  2. OTSyncService         – Quét Lịch công tác → OvertimeRecord
  3. KPIScoringService     – Tính điểm KPI tháng cho từng nhân viên
"""
from __future__ import annotations

import logging
import threading
from datetime import date, datetime, timedelta, time
from decimal import Decimal

from django.db.models import Count as models_Count, Q as models_Q, Sum as models_Sum

logger = logging.getLogger(__name__)


# ─────────────────────────────────────────────────────────────────────────────
# 1. TIMESHEET INIT SERVICE
# ─────────────────────────────────────────────────────────────────────────────

class TimesheetInitService:
    """
    Khởi tạo bảng chấm công mặc định cho một tháng.

    Quy tắc mặc định:
      - Thứ 2 → Thứ 7: FULL (N)
      - Chủ Nhật: để trống (không tạo bản ghi) → Admin tự điền nếu đi làm CN
      - Ngày nghỉ lễ (PublicHoliday): để trống giống Chủ Nhật

    Phạm vi nhân viên khớp UI Bảng chấm công:
      - Loại role admin / manager / project_manager
      - Loại phòng ban "Đội ngoài", "Giám đốc" (không phân biệt hoa thường)
      - Bắt buộc có phòng ban

    Nếu bản ghi đã tồn tại thì giữ nguyên (skip_existing=True mặc định).
    """

    # Chỉ hồ sơ technician (trang Nhân viên). Tài khoản tab Quản trị không vào chấm công.
    EXCLUDED_DEPTS = frozenset({'đội ngoài', 'giám đốc'})

    @staticmethod
    def _is_timesheet_dept(department: str | None) -> bool:
        if not department:
            return False
        return department.lower().strip() not in TimesheetInitService.EXCLUDED_DEPTS

    @staticmethod
    def _eligible_qs():
        from app.models import User
        from app.constants import UserRole
        return User.objects.filter(role=UserRole.TECHNICIAN)

    @staticmethod
    def get_eligible_employee_state(year: int, month: int) -> tuple[list[int], dict[int, int]]:
        """
        Nhân viên thuộc phạm vi bảng chấm công trong tháng.

        Trả về:
          - all_employee_ids: list[int]
          - termination_day_by_emp: {emp_id: day} — ngày nghỉ trong tháng (ô chỉ tạo tới day-1)
        """
        month_start = date(year, month, 1)
        qs = TimesheetInitService._eligible_qs()

        active_ids = {
            row['id']
            for row in qs.filter(status='active', is_terminated=False).values('id', 'department')
            if TimesheetInitService._is_timesheet_dept(row['department'])
        }
        terminated_rows = [
            row
            for row in qs.filter(
                is_terminated=True,
                termination_date__isnull=False,
                termination_date__gte=month_start,
            ).values('id', 'department', 'termination_date')
            if TimesheetInitService._is_timesheet_dept(row['department'])
        ]

        termination_day_by_emp = {}
        terminated_full_month_ids = set()
        for row in terminated_rows:
            t = row['termination_date']
            if t.year == year and t.month == month:
                termination_day_by_emp[row['id']] = t.day
            else:
                terminated_full_month_ids.add(row['id'])

        all_employee_ids = list(active_ids | terminated_full_month_ids | set(termination_day_by_emp.keys()))
        return all_employee_ids, termination_day_by_emp

    @staticmethod
    def init_month(year: int, month: int, skip_existing: bool = True) -> dict:
        """
        Tạo timesheets cho nhân viên còn làm việc trong tháng.

        - Nhân viên active (chưa nghỉ việc): tạo đủ ngày công.
        - Nhân viên đã nghỉ việc nhưng termination_date thuộc tháng này
          (hoặc sau ngày đầu tháng): vẫn khởi tạo, chỉ tới trước ngày nghỉ.
        - Từ tháng sau ngày nghỉ: không còn trong danh sách.

        Trả về {"created": int, "skipped": int, "employees": int}
        """
        import calendar
        from app.models import Timesheet, PublicHoliday

        all_employee_ids, termination_day_by_emp = TimesheetInitService.get_eligible_employee_state(year, month)

        if not all_employee_ids:
            return {'created': 0, 'skipped': 0, 'employees': 0, 'employee_ids': []}

        num_days = calendar.monthrange(year, month)[1]
        skipped_count = 0

        # Lấy tập hợp (employee_id, day) đã tồn tại nếu cần skip
        existing = set()
        if skip_existing:
            existing = set(
                Timesheet.objects.filter(year=year, month=month, employee_id__in=all_employee_ids)
                .values_list('employee_id', 'day')
            )

        holiday_days = set(
            PublicHoliday.objects.filter(date__year=year, date__month=month)
            .values_list('date__day', flat=True)
        )

        bulk_create_list = []
        for emp_id in all_employee_ids:
            last_work_day = termination_day_by_emp.get(emp_id)
            # Ngày nghỉ trở đi để trống → chỉ tạo tới day < termination_date.day
            max_day = (last_work_day - 1) if last_work_day is not None else num_days
            if max_day < 1:
                continue
            for day in range(1, max_day + 1):
                d = date(year, month, day)
                # Chủ Nhật (weekday() == 6) hoặc ngày nghỉ lễ → bỏ qua
                if d.weekday() == 6 or day in holiday_days:
                    continue
                if skip_existing and (emp_id, day) in existing:
                    skipped_count += 1
                    continue
                bulk_create_list.append(
                    Timesheet(
                        employee_id=emp_id,
                        year=year,
                        month=month,
                        day=day,
                        status=Timesheet.AttendanceStatus.FULL,
                        source=Timesheet.Source.AUTO,
                    )
                )

        # Đếm thật sau bulk_create (ignore_conflicts có thể bỏ qua race/duplicate)
        before_count = Timesheet.objects.filter(
            year=year, month=month, employee_id__in=all_employee_ids,
        ).count()
        if bulk_create_list:
            Timesheet.objects.bulk_create(bulk_create_list, ignore_conflicts=True)
        after_count = Timesheet.objects.filter(
            year=year, month=month, employee_id__in=all_employee_ids,
        ).count()
        created_count = max(0, after_count - before_count)

        logger.info(
            '[TimesheetInit] %d/%d: created=%d skipped=%d employees=%d',
            year, month, created_count, skipped_count, len(all_employee_ids),
        )
        return {
            'created': created_count,
            'skipped': skipped_count,
            'employees': len(all_employee_ids),
            'employee_ids': all_employee_ids,
        }

    @staticmethod
    def init_current_month() -> dict:
        today = date.today()
        return TimesheetInitService.init_month(today.year, today.month)


def _attendance_day_number(value: float) -> int | float:
    """Số nguyên giữ int; nửa ngày giữ .5 (khớp cột Tổng bảng chấm công)."""
    if value == int(value):
        return int(value)
    return value


def summarize_year_to_date_attendance(as_of: date | None = None) -> dict:
    """
    Số ngày đi làm và ngày nghỉ phép từ đầu năm đến as_of, lấy từ Timesheet.

    Cùng quy tắc cột Tổng của bảng chấm công:
      FULL = 1 ngày đi làm
      MORNING / AFTERNOON = 0.5 đi làm + 0.5 nghỉ phép
      LEAVE = 1 ngày nghỉ phép
      ABSENT, HOLIDAY và ngày không có bản ghi: không tính
    Ngày sau as_of (ô được khởi tạo sẵn trong tháng) không tính.
    """
    from app.models import Timesheet

    as_of = as_of or date.today()
    rows = (
        Timesheet.objects
        .filter(year=as_of.year)
        .filter(
            models_Q(month__lt=as_of.month)
            | models_Q(month=as_of.month, day__lte=as_of.day)
        )
        .values('employee_id')
        .annotate(
            full_days=models_Count('id', filter=models_Q(status=Timesheet.AttendanceStatus.FULL)),
            half_days=models_Count(
                'id',
                filter=models_Q(status__in=[
                    Timesheet.AttendanceStatus.MORNING,
                    Timesheet.AttendanceStatus.AFTERNOON,
                ]),
            ),
            leave_full=models_Count('id', filter=models_Q(status=Timesheet.AttendanceStatus.LEAVE)),
            comp_half=models_Count('id', filter=models_Q(status__in=list(Timesheet.COMP_HALF))),
        )
    )
    by_employee = {}
    for row in rows:
        half = row['half_days'] or 0
        work = (row['full_days'] or 0) + half * 0.5 + (row['comp_half'] or 0) * 0.5
        leave = (row['leave_full'] or 0) + half * 0.5
        by_employee[str(row['employee_id'])] = {
            'work_days': _attendance_day_number(work),
            'leave_days': _attendance_day_number(leave),
        }
    return {
        'year': as_of.year,
        'as_of': as_of.isoformat(),
        'by_employee': by_employee,
    }


# ─────────────────────────────────────────────────────────────────────────────
# 2. OT SYNC SERVICE
# ─────────────────────────────────────────────────────────────────────────────

# Luật lọc của lần sync_all đang chạy (theo luồng: gunicorn có thể chạy nhiều request cùng lúc).
_SYNC_RULES = threading.local()


class OTSyncService:
    """
    Quét Lịch công tác → bảng overtime_records (Tab Ngoài giờ / OT).

    Nguồn dữ liệu (khớp frontend Reports.jsx):
      - PersonnelTask — tất cả assignees
      - ConstructionWork — employee_ids / assignments
      - Repair (repair_location=at_site) — assigned_to_ids
      - ProjectTaskDailyStaffing — nhân sự theo ngày

    Nguồn OT khớp Lịch công tác:
      - Có «Khoản ngoài giờ» (time_from + time_to), hoặc
      - Ngày nghỉ (CN) trong khoảng task → mặc định khung HC.

    Phân công theo ngày (daily staffing):
      - Task/Hạng mục đã có lịch ngày: chỉ tạo OT cho NV được gán đúng ngày đó.
      - Ngày không gán (vd. CN trống 0/0) → không tính OT (khớp Lịch công tác).
      - Chưa có daily staffing (legacy) → dùng pool assignee như trước.

    Số giờ OT = max(0, (time_to − time_from) − break).
    Nghỉ (break) linh động theo overtime_date_notes[ngày]:
      - break_mode=auto (mặc định): ngày nghỉ + full khung HC (hoặc OT dài) → trừ default_lunch
      - break_mode=manual: trừ đúng break_minutes
      - break_mode=none: không trừ
    Đội ngoài: không tạo bản ghi OT (chỉ phòng Kỹ thuật).

    Unique key: (employee, source_type, source_id, work_date).
    """

    OT_ELIGIBLE_DEPT = 'kỹ thuật'
    EXTERNAL_TEAM_DEPT = 'đội ngoài'
    DEFAULT_LUNCH_BREAK_MINUTES = 90
    DEFAULT_AUTO_BREAK_MIN_OT_MINUTES = 360

    @staticmethod
    def _get_settings():
        from app.models import WorkScheduleSettings
        return WorkScheduleSettings.get_singleton()

    @staticmethod
    def _to_dt(value) -> datetime | None:
        if value is None:
            return None
        if isinstance(value, datetime):
            # Đưa về giờ VN naive để khớp Lịch công tác (tránh 01:00 UTC bị hiểu thành 01:00 local)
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
                if parsed.tzinfo is not None:
                    try:
                        from zoneinfo import ZoneInfo
                        parsed = parsed.astimezone(ZoneInfo('Asia/Ho_Chi_Minh'))
                    except Exception:
                        pass
                    parsed = parsed.replace(tzinfo=None)
                return parsed
            except ValueError:
                try:
                    return datetime.combine(date.fromisoformat(raw[:10]), time(0, 0))
                except ValueError:
                    return None
        return None

    @staticmethod
    def _naive(dt: datetime | None) -> datetime | None:
        if dt is None:
            return None
        if isinstance(dt, datetime) and dt.tzinfo is not None:
            try:
                from zoneinfo import ZoneInfo
                dt = dt.astimezone(ZoneInfo('Asia/Ho_Chi_Minh'))
            except Exception:
                pass
            return dt.replace(tzinfo=None)
        return dt

    @staticmethod
    def _to_date(value) -> date | None:
        if value is None:
            return None
        if isinstance(value, datetime):
            return value.date()
        if isinstance(value, date):
            return value
        if isinstance(value, str) and value.strip():
            try:
                return date.fromisoformat(value.strip()[:10])
            except ValueError:
                return None
        return None

    @staticmethod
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

    @staticmethod
    def _extract_user_ids(raw) -> list[int]:
        """Chuẩn hóa employee_ids / assigned_to_ids / assignments → list[int] duy nhất."""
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
            if uid and uid not in seen:
                seen.add(uid)
                ids.append(uid)
        return ids

    @staticmethod
    def _month_bounds(year: int, month: int) -> tuple[date, date]:
        import calendar
        last = calendar.monthrange(year, month)[1]
        return date(year, month, 1), date(year, month, last)

    @classmethod
    def _overlaps_month(cls, start_dt, end_dt, year: int | None, month: int | None) -> bool:
        if not year or not month:
            return True
        start = cls._to_date(start_dt)
        if not start:
            return False
        end = cls._to_date(end_dt) or start
        if end < start:
            end = start
        month_start, month_end = cls._month_bounds(year, month)
        return start <= month_end and end >= month_start

    @staticmethod
    def _is_off_day(d: date, settings) -> bool:
        if d.weekday() == 6 and getattr(settings, 'sunday_off', True):
            return True
        if d.weekday() == 5 and getattr(settings, 'saturday_off', False):
            return True
        return False

    @staticmethod
    def _parse_hhmm(value) -> time | None:
        """Parse 'HH:mm' / 'H:mm' / 'HH:mm:ss' → time."""
        if value is None:
            return None
        if isinstance(value, time):
            return value
        s = str(value).strip()
        if not s:
            return None
        for fmt in ('%H:%M:%S', '%H:%M'):
            try:
                return datetime.strptime(s, fmt).time()
            except ValueError:
                continue
        return None

    @classmethod
    def _note_entry(cls, notes, day_str: str):
        if not notes or not isinstance(notes, dict) or not day_str:
            return None
        return notes.get(day_str)

    @staticmethod
    def _is_ot_cleared(note_entry) -> bool:
        """True khi user đã «Xóa ghi chú» — chặn OT tay + tự động cho ngày đó."""
        if not isinstance(note_entry, dict):
            return False
        return bool(note_entry.get('ot_cleared') or note_entry.get('suppress_ot'))

    @classmethod
    def _period_from_note(cls, note_entry) -> tuple[time | None, time | None, str | None]:
        """
        Lấy (time_from, time_to, note_text) từ overtime_date_notes[day].
        Hỗ trợ object {time_from, time_to, note} hoặc chuỗi '17:00–21:00 (ghi chú)'.
        """
        if note_entry is None or note_entry == '':
            return None, None, None
        if isinstance(note_entry, dict):
            t_from = cls._parse_hhmm(note_entry.get('time_from') or note_entry.get('from'))
            t_to = cls._parse_hhmm(note_entry.get('time_to') or note_entry.get('to'))
            note_text = note_entry.get('note') or note_entry.get('text') or None
            if isinstance(note_text, str):
                note_text = note_text.strip() or None
            return t_from, t_to, note_text
        raw = str(note_entry).strip()
        if not raw:
            return None, None, None
        import re
        paren = re.match(r'^(.+?)\s*\((.+)\)\s*$', raw)
        period_str = paren.group(1).strip() if paren else raw
        note_text = paren.group(2).strip() if paren else None
        m = re.match(
            r'(\d{1,2}):(\d{2})\s*[–\-]\s*(\d{1,2}):(\d{2})',
            period_str,
        )
        if not m:
            return None, None, note_text or raw
        t_from = time(int(m.group(1)), int(m.group(2)))
        t_to = time(int(m.group(3)), int(m.group(4)))
        return t_from, t_to, note_text

    @staticmethod
    def _hours_between(t_from: time, t_to: time) -> Decimal:
        start_m = t_from.hour * 60 + t_from.minute
        end_m = t_to.hour * 60 + t_to.minute
        # Qua đêm (vd. 22:00–02:00)
        if end_m < start_m:
            end_m += 24 * 60
        hours = (end_m - start_m) / 60
        return Decimal(str(round(max(hours, 0), 2)))

    @classmethod
    def _covers_full_business_day(cls, t_from: time, t_to: time, settings) -> bool:
        """True khi khoảng TG bao phủ cả khung HC (vd. 08:00–17:00)."""
        biz_start = settings.business_hour_start
        biz_end = settings.business_hour_end
        start_m = t_from.hour * 60 + t_from.minute
        end_m = t_to.hour * 60 + t_to.minute
        if end_m < start_m:
            end_m += 24 * 60
        biz_start_m = biz_start.hour * 60 + biz_start.minute
        biz_end_m = biz_end.hour * 60 + biz_end.minute
        return start_m <= biz_start_m and end_m >= biz_end_m

    @staticmethod
    def _normalize_break_mode(raw) -> str:
        mode = str(raw or 'auto').strip().lower()
        if mode in ('manual', 'none', 'auto'):
            return mode
        return 'auto'

    @classmethod
    def _default_lunch_minutes(cls, settings) -> int:
        try:
            n = int(getattr(settings, 'default_lunch_break_minutes', cls.DEFAULT_LUNCH_BREAK_MINUTES))
        except (TypeError, ValueError):
            n = cls.DEFAULT_LUNCH_BREAK_MINUTES
        return max(0, n)

    @classmethod
    def _auto_break_min_ot_minutes(cls, settings) -> int:
        try:
            n = int(getattr(settings, 'auto_break_min_ot_minutes', cls.DEFAULT_AUTO_BREAK_MIN_OT_MINUTES))
        except (TypeError, ValueError):
            n = cls.DEFAULT_AUTO_BREAK_MIN_OT_MINUTES
        return max(0, n)

    @classmethod
    def _gross_minutes(cls, t_from: time, t_to: time) -> int:
        start_m = t_from.hour * 60 + t_from.minute
        end_m = t_to.hour * 60 + t_to.minute
        if end_m < start_m:
            end_m += 24 * 60
        return max(end_m - start_m, 0)

    @classmethod
    def _resolve_break_minutes(
        cls,
        note_entry,
        t_from: time,
        t_to: time,
        settings,
        *,
        is_off_day: bool,
    ) -> int:
        """
        Phút nghỉ trong khoảng OT (không tính vào ot_hours).
        break_mode: auto | manual | none — lưu trong overtime_date_notes[ngày].
        """
        gross_m = cls._gross_minutes(t_from, t_to)
        if gross_m <= 0:
            return 0

        break_mode = 'auto'
        manual_minutes = None
        if isinstance(note_entry, dict):
            break_mode = cls._normalize_break_mode(note_entry.get('break_mode'))
            raw = note_entry.get('break_minutes')
            if raw is None:
                raw = note_entry.get('break_mins')
            if raw is not None and str(raw).strip() != '':
                try:
                    manual_minutes = max(0, int(raw))
                except (TypeError, ValueError):
                    manual_minutes = None

        if break_mode == 'none':
            return 0
        if break_mode == 'manual':
            return min(manual_minutes or 0, gross_m)

        # auto — tương thích rule cũ: CN full ca trừ nghỉ trưa mặc định
        if not is_off_day:
            return 0
        default_lunch = cls._default_lunch_minutes(settings)
        min_ot = cls._auto_break_min_ot_minutes(settings)
        if cls._covers_full_business_day(t_from, t_to, settings) or gross_m >= min_ot:
            return min(default_lunch, gross_m)
        return 0

    @classmethod
    def _compute_ot_hours(
        cls,
        t_from: time,
        t_to: time,
        settings,
        *,
        is_off_day: bool,
        note_entry=None,
    ) -> tuple[Decimal, Decimal, int]:
        """
        Trả (ot_hours, gross_hours, break_minutes).
        ot_hours = max(0, gross − break).
        """
        gross = cls._hours_between(t_from, t_to)
        if gross <= 0:
            return Decimal('0'), Decimal('0'), 0
        break_m = cls._resolve_break_minutes(
            note_entry, t_from, t_to, settings, is_off_day=is_off_day,
        )
        break_h = Decimal(str(round(break_m / 60, 2)))
        ot = Decimal(str(round(max(gross - break_h, Decimal('0')), 2)))
        return ot, gross, break_m

    @classmethod
    def _sunday_ot_hours(cls, t_from: time, t_to: time, settings, note_entry=None) -> Decimal:
        """Tương thích cũ — giờ OT ngày nghỉ (đã trừ break)."""
        ot, _, _ = cls._compute_ot_hours(
            t_from, t_to, settings, is_off_day=True, note_entry=note_entry,
        )
        return ot

    @classmethod
    def _build_day_row_times(
        cls,
        day: date,
        index: int,
        total_days: int,
        start_dt: datetime,
        end_dt: datetime | None,
        settings,
    ) -> tuple[datetime, datetime]:
        """Khớp scheduleExpandUtils.buildDayRowTimes — dùng khi thiếu Khoản ngoài giờ."""
        start_dt = cls._naive(start_dt)
        end_dt = cls._naive(end_dt) or start_dt
        is_first = index == 0
        is_last = index == total_days - 1
        biz_start = settings.business_hour_start
        biz_end = settings.business_hour_end

        if cls._is_off_day(day, settings):
            if is_first and is_last:
                return start_dt, end_dt
            if is_first:
                return start_dt, datetime.combine(day, time(23, 59, 0))
            if is_last:
                return datetime.combine(day, time(0, 0, 0)), end_dt
            return datetime.combine(day, time(0, 0, 0)), datetime.combine(day, time(23, 59, 0))

        if is_first and is_last:
            return start_dt, end_dt
        if is_first:
            return start_dt, datetime.combine(day, biz_end)
        if is_last:
            return datetime.combine(day, biz_start), end_dt
        return datetime.combine(day, biz_start), datetime.combine(day, biz_end)

    @classmethod
    def _fallback_period_hours(
        cls,
        day: date,
        row_start: datetime | None,
        row_end: datetime | None,
        settings,
    ) -> tuple[time | None, time | None, Decimal, bool, bool]:
        """
        Khi đã đánh dấu OT nhưng chưa có Khoản ngoài giờ (time_from/time_to):
        suy ra khoảng TG giống cột «Khoản TG ngoài giờ» trên Lịch công tác.
        Trả về (t_from, t_to, hours, is_sunday, is_after_hours).
        """
        row_start = cls._naive(row_start)
        row_end = cls._naive(row_end)
        off_day = cls._is_off_day(day, settings)
        is_sunday = day.weekday() == 6 and off_day
        biz_start = settings.business_hour_start
        biz_end = settings.business_hour_end

        if off_day:
            # CN/ngày nghỉ: mặc định khung HC; trừ nghỉ theo settings (auto)
            hours, _, _ = cls._compute_ot_hours(
                biz_start, biz_end, settings, is_off_day=True, note_entry=None,
            )
            return biz_start, biz_end, hours, is_sunday, False

        # Ngày hành chính: phần ngoài khung HC (trước start / sau end)
        if not row_start:
            hours = cls._hours_between(biz_start, biz_end)
            return biz_start, biz_end, hours, False, True

        end = row_end or row_start
        segments: list[tuple[time, time]] = []
        day_biz_start = datetime.combine(day, biz_start)
        day_biz_end = datetime.combine(day, biz_end)

        if row_start < day_biz_start:
            early_end = end if end < day_biz_start else day_biz_start
            if early_end > row_start:
                segments.append((row_start.time(), early_end.time()))
        if end > day_biz_end:
            late_start = row_start if row_start > day_biz_end else day_biz_end
            if end > late_start:
                segments.append((late_start.time(), end.time()))

        if segments:
            # Gộp giờ; lưu khoảng đầu–cuối bao quát
            total = sum(
                (cls._hours_between(a, b) for a, b in segments),
                Decimal('0'),
            )
            return segments[0][0], segments[-1][1], total, False, True

        # Manual mark trên ngày HC nhưng giờ nằm trong khung → dùng cả ca
        if row_start and end and end > row_start:
            hours = Decimal(str(round((end - row_start).total_seconds() / 3600, 2)))
            return row_start.time(), end.time(), hours, False, True

        hours = cls._hours_between(biz_start, biz_end)
        return biz_start, biz_end, hours, False, True

    @classmethod
    def _iter_ot_days(
        cls,
        start_dt: datetime,
        end_dt: datetime | None,
        overtime_dates,
        overtime_date_notes,
        excluded_dates,
        settings,
        year: int | None = None,
        month: int | None = None,
    ):
        """
        Yield (work_date, ot_start, ot_end, is_sunday, is_after_hours,
               ot_hours, note_text, gross_hours, break_minutes)

        Nguồn OT khớp Lịch công tác:
          1) Có Khoản ngoài giờ (time_from + time_to) trong overtime_date_notes
          2) Ngày nghỉ (CN / T7 nếu bật) nằm trong khoảng task — tự hiện OT trên lịch
             → dùng Khoản nếu có, không thì khung HC (vd. 08:00–17:00)
        """
        from app.overtime_utils import iter_calendar_days

        notes = overtime_date_notes if isinstance(overtime_date_notes, dict) else {}
        excluded = cls._normalize_date_set(excluded_dates)
        marked = cls._normalize_date_set(overtime_dates)

        month_start = month_end = None
        if year and month:
            month_start, month_end = cls._month_bounds(year, month)

        candidates: set[str] = set()

        # 1) Ngày có Khoản ngoài giờ
        for day_str, entry in notes.items():
            day_key = str(day_str)[:10] if day_str else ''
            if len(day_key) < 10:
                continue
            t_from, t_to, _ = cls._period_from_note(entry)
            if t_from and t_to:
                candidates.add(day_key)

        # 2) Ngày nghỉ (CN…) trong khoảng thực hiện task — khớp badge OT trên lịch
        start_dt = cls._naive(start_dt)
        end_dt = cls._naive(end_dt) or start_dt
        if start_dt:
            for d in iter_calendar_days(start_dt, end_dt):
                if cls._is_off_day(d, settings):
                    candidates.add(d.isoformat())

        # 3) overtime_dates là ngày nghỉ (đánh dấu thủ công) cũng đưa vào
        for day_key in marked:
            try:
                d = date.fromisoformat(day_key)
            except ValueError:
                continue
            if cls._is_off_day(d, settings):
                candidates.add(day_key)

        if not candidates:
            return

        biz_start = settings.business_hour_start
        biz_end = settings.business_hour_end

        for day_key in sorted(candidates):
            if day_key in excluded:
                continue
            try:
                day = date.fromisoformat(day_key)
            except ValueError:
                continue
            if month_start and (day < month_start or day > month_end):
                continue

            note_entry = cls._note_entry(notes, day_key)
            if cls._is_ot_cleared(note_entry):
                continue
            t_from, t_to, note_text = cls._period_from_note(note_entry)
            off_day = cls._is_off_day(day, settings)
            is_sunday = day.weekday() == 6 and off_day

            if t_from and t_to:
                ot_hours, gross_hours, break_m = cls._compute_ot_hours(
                    t_from, t_to, settings, is_off_day=off_day, note_entry=note_entry,
                )
                if ot_hours <= 0:
                    continue
                ot_start = datetime.combine(day, t_from)
                ot_end = datetime.combine(day, t_to)
                if ot_end < ot_start:
                    ot_end = ot_end + timedelta(days=1)
                yield (
                    day, ot_start, ot_end, is_sunday, (not off_day),
                    ot_hours, note_text, gross_hours, break_m,
                )
                continue

            # Không có Khoản: chỉ giữ ngày nghỉ (CN) — dùng khung HC như cột Khoản trên lịch
            if not off_day:
                continue

            ot_hours, gross_hours, break_m = cls._compute_ot_hours(
                biz_start, biz_end, settings, is_off_day=True, note_entry=note_entry,
            )
            if ot_hours <= 0:
                continue
            # Ghi chú text-only (không có time_from/to) vẫn lấy nếu có
            if not note_text:
                raw = note_entry
                if isinstance(raw, dict):
                    note_text = (raw.get('note') or raw.get('text') or '') or None
                    if isinstance(note_text, str):
                        note_text = note_text.strip() or None
                elif isinstance(raw, str) and raw.strip():
                    note_text = raw.strip()

            yield (
                day,
                datetime.combine(day, biz_start),
                datetime.combine(day, biz_end),
                is_sunday,
                False,
                ot_hours,
                note_text,
                gross_hours,
                break_m,
            )

    @classmethod
    def _span_has_off_day(
        cls, start_dt, end_dt, settings, year: int | None = None, month: int | None = None,
    ) -> bool:
        from app.overtime_utils import iter_calendar_days

        start_dt = cls._naive(cls._to_dt(start_dt) if not isinstance(start_dt, datetime) else start_dt)
        if not start_dt:
            return False
        end_raw = end_dt
        if end_raw is not None and not isinstance(end_raw, datetime):
            end_raw = cls._to_dt(end_raw)
        end_dt = cls._naive(end_raw) or start_dt
        month_start = month_end = None
        if year and month:
            month_start, month_end = cls._month_bounds(year, month)
        for d in iter_calendar_days(start_dt, end_dt):
            if month_start and (d < month_start or d > month_end):
                continue
            if cls._is_off_day(d, settings):
                return True
        return False

    @staticmethod
    def _display_dedupe_key(
        employee_id: int,
        work_date: date,
        building_name: str,
        work_type: str,
    ) -> tuple:
        """Khớp Lịch công tác: gộp task trùng NV + ngày + công trình + loại."""
        return (
            employee_id,
            work_date,
            (building_name or '').strip().casefold(),
            (work_type or '').strip().lower(),
        )

    @classmethod
    def _upsert(
        cls,
        *,
        employee_id: int,
        source_type: str,
        source_id: int,
        source_code: str,
        building_name: str = '',
        work_type: str = '',
        work_date: date,
        row_start: datetime | None,
        row_end: datetime | None,
        ot_hours: Decimal,
        is_sunday: bool,
        is_after_hours: bool,
        note: str | None = None,
        gross_hours: Decimal | None = None,
        break_minutes: int = 0,
        seen: set | None = None,
        display_seen: set | None = None,
    ) -> bool:
        """Upsert OT. Trả False nếu bỏ qua vì đã có bản ghi hiển thị trùng (đợt song song)."""
        from app.models import OvertimeRecord

        lookup = {
            'employee_id': employee_id,
            'source_type': source_type,
            'source_id': source_id,
            'work_date': work_date,
        }
        existing = (
            OvertimeRecord.objects
            .filter(**lookup)
            .only('id', 'manual_override')
            .first()
        )
        rules = getattr(_SYNC_RULES, 'value', None)
        # Bản ghi chỉnh tay trên Tab OT — giữ nguyên, vẫn đánh dấu seen để không bị purge
        if existing and existing.manual_override:
            if seen is not None:
                seen.add((employee_id, source_type, source_id, work_date))
            if display_seen is not None:
                display_seen.add(
                    cls._display_dedupe_key(employee_id, work_date, building_name, work_type)
                )
            return True

        if display_seen is not None:
            dkey = cls._display_dedupe_key(employee_id, work_date, building_name, work_type)
            if dkey in display_seen:
                return False

        # Luật 2026-10-30 (services/ot_sync_rules.py): lưới theo ngày, phiên OT là nguồn chính, không cộng chồng.
        if rules is not None:
            allowed, free_minutes = rules.allow(
                employee_id=employee_id, record_type=source_type, source_id=source_id,
                day=work_date, row_start=row_start, row_end=row_end,
            )
            if not allowed:
                return False
            if free_minutes is not None:
                ot_hours = Decimal(str(round(free_minutes / 60, 2)))
                gross_hours = ot_hours
                break_minutes = 0
                note = f'{note} · trừ giờ trùng việc khác' if note else 'Trừ giờ trùng việc khác cùng ngày'
        if display_seen is not None:
            display_seen.add(dkey)

        if gross_hours is None:
            gross_hours = ot_hours

        OvertimeRecord.objects.update_or_create(
            employee_id=employee_id,
            source_type=source_type,
            source_id=source_id,
            work_date=work_date,
            defaults={
                'source_code': source_code or '',
                'building_name': (building_name or '')[:255],
                'work_type': (work_type or '')[:20],
                'ot_start_time': row_start.time() if row_start else None,
                'ot_end_time': row_end.time() if row_end else None,
                'gross_hours': gross_hours,
                'break_minutes': max(0, int(break_minutes or 0)),
                'ot_hours': ot_hours,
                'is_sunday': is_sunday,
                'is_after_hours': is_after_hours,
                'note': note,
            },
        )
        if seen is not None:
            seen.add((employee_id, source_type, source_id, work_date))
        return True

    @classmethod
    def _notes_have_khoan(cls, notes) -> bool:
        """True nếu overtime_date_notes có ít nhất 1 ngày với time_from + time_to."""
        if not isinstance(notes, dict) or not notes:
            return False
        for entry in notes.values():
            t_from, t_to, _ = cls._period_from_note(entry)
            if t_from and t_to:
                return True
        return False

    @staticmethod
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

    @staticmethod
    def _normalize_department(department: str | None) -> str:
        if not department:
            return ''
        return department.strip().casefold()

    @classmethod
    def _is_external_team_department(cls, department: str | None) -> bool:
        """Đội ngoài — không gắn OT."""
        return cls._normalize_department(department) == cls.EXTERNAL_TEAM_DEPT

    @classmethod
    def _is_ot_eligible_department(cls, department: str | None) -> bool:
        """Chỉ phòng Kỹ thuật được tính OT (Đội ngoài và phòng khác loại trừ)."""
        return cls._normalize_department(department) == cls.OT_ELIGIBLE_DEPT

    @staticmethod
    def _is_ky_thuat_department(department: str | None) -> bool:
        """Alias tương thích — phòng ban Kỹ thuật (không phân biệt hoa thường)."""
        return OTSyncService._is_ot_eligible_department(department)

    @classmethod
    def _filter_ky_thuat_employee_ids(cls, emp_ids: list[int]) -> list[int]:
        """Chỉ giữ NV phòng Kỹ thuật — Đội ngoài không gắn OT."""
        if not emp_ids:
            return []
        from app.models import User

        allowed = set(
            User.objects.filter(id__in=emp_ids)
            .exclude(department__isnull=True)
            .exclude(department='')
            .values_list('id', 'department')
        )
        return [
            uid for uid, dept in allowed
            if cls._is_ot_eligible_department(dept)
        ]

    @classmethod
    def _employee_ids_for_ot_day(
        cls,
        work_date: date,
        pool_ids: list[int],
        day_map: dict | None,
        ky_thuat_daily_ids: set[int] | None = None,
    ) -> list[int]:
        """
        NV được tính OT trong một ngày.
        Có daily staffing → chỉ NV gán đúng ngày (0/0 → rỗng).
        Không có → dùng pool assignee (legacy).
        """
        if not day_map:
            return list(pool_ids)
        day_uids = day_map.get(work_date.isoformat(), set()) or set()
        if ky_thuat_daily_ids is not None:
            return [uid for uid in day_uids if uid in ky_thuat_daily_ids]
        return cls._filter_ky_thuat_employee_ids(list(day_uids))

    @classmethod
    def sync_personnel_tasks(
        cls,
        year: int | None = None,
        month: int | None = None,
        seen: set | None = None,
        display_seen: set | None = None,
    ) -> int:
        """Đồng bộ OT từ PersonnelTask — chỉ ngày có Khoản ngoài giờ; NV phòng Kỹ thuật."""
        from app.models import OvertimeRecord, PersonnelTask, UserBuildingAssignment
        from app.services.personnel_task_daily_staffing import load_daily_user_ids_by_task_date

        settings = cls._get_settings()
        # Khớp Lịch công tác: không chỉ status=active (vd. sự cố Hoàn thành = completed)
        qs = (
            PersonnelTask.objects
            .filter(from_execution_plan=False)
            .exclude(status__in=['cancelled', 'deleted', 'inactive'])
            # Sự cố: Incident là nguồn sự thật lịch/OT — không sync từ PT work_type=incident
            .exclude(work_type='incident')
            .select_related('building')
            .order_by('pk')
        )
        daily_by_task = load_daily_user_ids_by_task_date(qs.values_list('pk', flat=True))

        source_type_map = {
            'maintenance': OvertimeRecord.SourceType.MAINTENANCE,
            'construction': OvertimeRecord.SourceType.CONSTRUCTION,
        }

        count = 0
        for task in qs.iterator(chunk_size=200):
            notes_map = task.overtime_date_notes if isinstance(task.overtime_date_notes, dict) else {}
            start_dt = cls._to_dt(task.execution_date)
            end_dt = cls._to_dt(task.end_date) or start_dt
            has_khoan = cls._notes_have_khoan(notes_map)
            has_sunday = bool(
                start_dt and cls._span_has_off_day(start_dt, end_dt, settings, year, month)
            )
            if not has_khoan and not has_sunday:
                # Còn trường hợp overtime_dates là CN ngoài span? hiếm — bỏ qua
                marked_off = False
                for ds in cls._normalize_date_set(task.overtime_dates):
                    try:
                        d = date.fromisoformat(ds)
                    except ValueError:
                        continue
                    if year and month:
                        ms, me = cls._month_bounds(year, month)
                        if d < ms or d > me:
                            continue
                    if cls._is_off_day(d, settings):
                        marked_off = True
                        break
                if not marked_off:
                    continue

            if not start_dt:
                start_dt = cls._to_dt(next(iter(notes_map.keys()), None)) if notes_map else None
            if not start_dt:
                continue
            end_dt = end_dt or start_dt

            emp_ids = cls._extract_user_ids(
                list(UserBuildingAssignment.objects.filter(
                    personnel_task_id=task.pk, status='active',
                ).values_list('user_id', flat=True))
            )
            if task.leader_id and task.leader_id not in emp_ids:
                emp_ids.append(task.leader_id)
            emp_ids = cls._filter_ky_thuat_employee_ids(emp_ids)
            day_map = daily_by_task.get(task.pk) or {}
            has_daily = bool(day_map)
            if not emp_ids and not has_daily:
                continue

            ky_thuat_daily_ids = None
            if has_daily:
                all_daily_uids: set[int] = set()
                for uids in day_map.values():
                    all_daily_uids |= set(uids)
                ky_thuat_daily_ids = set(cls._filter_ky_thuat_employee_ids(list(all_daily_uids)))

            source_type = source_type_map.get(task.work_type, OvertimeRecord.SourceType.MAINTENANCE)
            work_type = (task.work_type or 'maintenance').strip().lower()
            building_name = ''
            if getattr(task, 'building', None) is not None:
                building_name = (task.building.name or '').strip()

            for day, row_start, row_end, is_sunday, is_after_hours, ot_hours, note_text, gross_hours, break_m in cls._iter_ot_days(
                start_dt, end_dt, task.overtime_dates, notes_map, task.excluded_dates,
                settings, year, month,
            ):
                day_emp_ids = cls._employee_ids_for_ot_day(
                    day, emp_ids, day_map if has_daily else None, ky_thuat_daily_ids,
                )
                if not day_emp_ids:
                    continue
                for emp_id in day_emp_ids:
                    if cls._upsert(
                        employee_id=emp_id,
                        source_type=source_type,
                        source_id=task.pk,
                        source_code=f'PT-{task.pk}',
                        building_name=building_name,
                        work_type=work_type,
                        work_date=day,
                        row_start=row_start,
                        row_end=row_end,
                        ot_hours=ot_hours,
                        is_sunday=is_sunday,
                        is_after_hours=is_after_hours,
                        note=note_text,
                        gross_hours=gross_hours,
                        break_minutes=break_m,
                        seen=seen,
                        display_seen=display_seen,
                    ):
                        count += 1

        logger.info('[OTSync] PersonnelTask: %d records upserted', count)
        return count

    @classmethod
    def sync_construction_works(
        cls,
        year: int | None = None,
        month: int | None = None,
        seen: set | None = None,
        display_seen: set | None = None,
    ) -> int:
        """Đồng bộ OT từ ConstructionWork — chỉ ngày có Khoản ngoài giờ."""
        from app.models import ConstructionWork, ConstructionWorkAssignment, OvertimeRecord
        from app.services.construction_work_daily_staffing import load_daily_user_ids_by_work_date

        settings = cls._get_settings()
        qs = ConstructionWork.objects.exclude(status='cancelled').order_by('pk')
        daily_by_cw = load_daily_user_ids_by_work_date(qs.values_list('pk', flat=True))

        count = 0
        for cw in qs.iterator(chunk_size=200):
            notes_map = cw.overtime_date_notes if isinstance(cw.overtime_date_notes, dict) else {}
            start_dt = cls._to_dt(cw.start_date)
            end_dt = cls._to_dt(cw.end_date) or start_dt
            has_khoan = cls._notes_have_khoan(notes_map)
            has_sunday = bool(start_dt and cls._span_has_off_day(start_dt, end_dt, settings, year, month))
            if not has_khoan and not has_sunday:
                continue

            if not start_dt:
                start_dt = cls._to_dt(next(iter(notes_map.keys()), None)) if notes_map else None
            if not start_dt:
                continue
            end_dt = end_dt or start_dt

            emp_ids = cls._extract_user_ids(cw.employee_ids)
            assign_ids = list(
                ConstructionWorkAssignment.objects.filter(
                    construction_work_id=cw.pk, status='active',
                ).values_list('user_id', flat=True)
            )
            for uid in assign_ids:
                if uid and uid not in emp_ids:
                    emp_ids.append(uid)
            if cw.employee_id and cw.employee_id not in emp_ids:
                emp_ids.append(cw.employee_id)
            if cw.leader_id and cw.leader_id not in emp_ids:
                emp_ids.append(cw.leader_id)
            emp_ids = cls._filter_ky_thuat_employee_ids(emp_ids)
            day_map = daily_by_cw.get(cw.pk) or {}
            has_daily = bool(day_map)
            if not emp_ids and not has_daily:
                continue

            ky_thuat_daily_ids = None
            if has_daily:
                all_daily_uids: set[int] = set()
                for uids in day_map.values():
                    all_daily_uids |= set(uids)
                ky_thuat_daily_ids = set(cls._filter_ky_thuat_employee_ids(list(all_daily_uids)))

            building_name = (cw.building_name or '').strip()

            for day, row_start, row_end, is_sunday, is_after_hours, ot_hours, note_text, gross_hours, break_m in cls._iter_ot_days(
                start_dt, end_dt, cw.overtime_dates, notes_map, cw.excluded_dates,
                settings, year, month,
            ):
                day_emp_ids = cls._employee_ids_for_ot_day(
                    day, emp_ids, day_map if has_daily else None, ky_thuat_daily_ids,
                )
                if not day_emp_ids:
                    continue
                for emp_id in day_emp_ids:
                    if cls._upsert(
                        employee_id=emp_id,
                        source_type=OvertimeRecord.SourceType.CONSTRUCTION,
                        source_id=cw.pk,
                        source_code=f'CW-{cw.pk}',
                        building_name=building_name,
                        work_type='construction',
                        work_date=day,
                        row_start=row_start,
                        row_end=row_end,
                        ot_hours=ot_hours,
                        is_sunday=is_sunday,
                        is_after_hours=is_after_hours,
                        note=note_text,
                        gross_hours=gross_hours,
                        break_minutes=break_m,
                        seen=seen,
                        display_seen=display_seen,
                    ):
                        count += 1

        logger.info('[OTSync] ConstructionWork: %d records upserted', count)
        return count

    @classmethod
    def sync_repairs(
        cls,
        year: int | None = None,
        month: int | None = None,
        seen: set | None = None,
        display_seen: set | None = None,
    ) -> int:
        """Đồng bộ OT từ Repair — Khoản ngoài giờ + CN trong khoảng sửa."""
        from app.models import OvertimeRecord, Repair

        settings = cls._get_settings()
        qs = Repair.objects.filter(repair_location='at_site').select_related(
            'equipment', 'equipment__building',
        ).order_by('pk')

        count = 0
        for repair in qs.iterator(chunk_size=200):
            notes_map = repair.overtime_date_notes if isinstance(repair.overtime_date_notes, dict) else {}
            start_dt = cls._to_dt(repair.receive_date)
            end_dt = cls._to_dt(repair.actual_return_date) or start_dt
            has_khoan = cls._notes_have_khoan(notes_map)
            has_sunday = bool(start_dt and cls._span_has_off_day(start_dt, end_dt, settings, year, month))
            if not has_khoan and not has_sunday:
                continue

            if not start_dt:
                start_dt = cls._to_dt(next(iter(notes_map.keys()), None)) if notes_map else None
            if not start_dt:
                continue
            end_dt = end_dt or start_dt

            emp_ids = cls._extract_user_ids(repair.assigned_to_ids)
            emp_ids = cls._filter_ky_thuat_employee_ids(emp_ids)
            if not emp_ids:
                continue

            building_name = cls._repair_building_name(repair)

            for day, row_start, row_end, is_sunday, is_after_hours, ot_hours, note_text, gross_hours, break_m in cls._iter_ot_days(
                start_dt, end_dt, repair.overtime_dates, notes_map, repair.excluded_dates,
                settings, year, month,
            ):
                for emp_id in emp_ids:
                    if cls._upsert(
                        employee_id=emp_id,
                        source_type=OvertimeRecord.SourceType.REPAIR,
                        source_id=repair.pk,
                        source_code=f'SC-{repair.pk}',
                        building_name=building_name,
                        work_type='repair',
                        work_date=day,
                        row_start=row_start,
                        row_end=row_end,
                        ot_hours=ot_hours,
                        is_sunday=is_sunday,
                        is_after_hours=is_after_hours,
                        note=note_text,
                        gross_hours=gross_hours,
                        break_minutes=break_m,
                        seen=seen,
                        display_seen=display_seen,
                    ):
                        count += 1

        logger.info('[OTSync] Repairs: %d records upserted', count)
        return count

    @classmethod
    def sync_incidents(
        cls,
        year: int | None = None,
        month: int | None = None,
        seen: set | None = None,
        display_seen: set | None = None,
    ) -> int:
        """Đồng bộ OT từ Incident (Sự cố) — Khoản ngoài giờ + ngày nghỉ trong khoảng thực hiện."""
        from app.models import Incident, OvertimeRecord, PersonnelTask
        from app.services.personnel_task_daily_staffing import load_daily_user_ids_by_task_date

        settings = cls._get_settings()
        qs = (
            Incident.objects
            .filter(execution_start__isnull=False)
            .select_related('building')
            .order_by('pk')
        )

        # Lưới ngày sự cố nằm trên PersonnelTask linked (work_type=incident)
        linked_pts = list(
            PersonnelTask.objects
            .filter(work_type='incident', incident_id__isnull=False)
            .values_list('id', 'incident_id')
        )
        incident_pt_map = {inc_id: pt_id for pt_id, inc_id in linked_pts if inc_id}
        daily_by_pt = load_daily_user_ids_by_task_date(
            [pt_id for pt_id, _ in linked_pts]
        ) if linked_pts else {}

        count = 0
        for incident in qs.iterator(chunk_size=200):
            notes_map = (
                incident.overtime_date_notes
                if isinstance(incident.overtime_date_notes, dict)
                else {}
            )
            start_dt = cls._to_dt(incident.execution_start)
            end_dt = cls._to_dt(incident.execution_end) or start_dt
            has_khoan = cls._notes_have_khoan(notes_map)
            has_sunday = bool(
                start_dt and cls._span_has_off_day(start_dt, end_dt, settings, year, month)
            )
            if not has_khoan and not has_sunday:
                marked_off = False
                for ds in cls._normalize_date_set(incident.overtime_dates):
                    try:
                        d = date.fromisoformat(ds)
                    except ValueError:
                        continue
                    if year and month:
                        ms, me = cls._month_bounds(year, month)
                        if d < ms or d > me:
                            continue
                    if cls._is_off_day(d, settings):
                        marked_off = True
                        break
                if not marked_off:
                    continue

            if not start_dt:
                start_dt = cls._to_dt(next(iter(notes_map.keys()), None)) if notes_map else None
            if not start_dt:
                continue
            end_dt = end_dt or start_dt

            emp_ids = cls._extract_user_ids(incident.assigned_user_ids)
            if incident.leader_id and incident.leader_id not in emp_ids:
                emp_ids.append(incident.leader_id)
            emp_ids = cls._filter_ky_thuat_employee_ids(emp_ids)

            pt_id = incident_pt_map.get(incident.pk)
            day_map = daily_by_pt.get(pt_id) if pt_id else None
            has_daily = bool(day_map)
            if not emp_ids and not has_daily:
                continue

            ky_thuat_daily_ids = None
            if has_daily:
                all_daily_uids: set[int] = set()
                for uids in day_map.values():
                    all_daily_uids |= set(uids)
                ky_thuat_daily_ids = set(cls._filter_ky_thuat_employee_ids(list(all_daily_uids)))

            building_name = ''
            if getattr(incident, 'building', None) is not None:
                building_name = (incident.building.name or '').strip()

            for day, row_start, row_end, is_sunday, is_after_hours, ot_hours, note_text, gross_hours, break_m in cls._iter_ot_days(
                start_dt, end_dt, incident.overtime_dates, notes_map,
                getattr(incident, 'excluded_dates', None),
                settings, year, month,
            ):
                day_emp_ids = cls._employee_ids_for_ot_day(
                    day, emp_ids, day_map if has_daily else None, ky_thuat_daily_ids,
                )
                if not day_emp_ids:
                    continue
                for emp_id in day_emp_ids:
                    if cls._upsert(
                        employee_id=emp_id,
                        source_type=OvertimeRecord.SourceType.INCIDENT,
                        source_id=incident.pk,
                        source_code=f'INC-{incident.pk}',
                        building_name=building_name,
                        work_type='incident',
                        work_date=day,
                        row_start=row_start,
                        row_end=row_end,
                        ot_hours=ot_hours,
                        is_sunday=is_sunday,
                        is_after_hours=is_after_hours,
                        note=note_text,
                        gross_hours=gross_hours,
                        break_minutes=break_m,
                        seen=seen,
                        display_seen=display_seen,
                    ):
                        count += 1

        logger.info('[OTSync] Incidents: %d records upserted', count)
        return count

    @classmethod
    def sync_project_tasks(
        cls,
        year: int | None = None,
        month: int | None = None,
        seen: set | None = None,
        display_seen: set | None = None,
    ) -> int:
        """Đồng bộ OT từ ProjectTaskDailyStaffing — chỉ ngày có Khoản ngoài giờ."""
        from app.models import OvertimeRecord, ProjectTaskDailyStaffing
        from app.services.project_schema import (
            project_daily_staffing_table_ready,
            project_task_work_schedule_fields_ready,
        )

        if not project_daily_staffing_table_ready():
            logger.info('[OTSync] ProjectTasks: daily staffing table not ready — skipped')
            return 0
        if not project_task_work_schedule_fields_ready():
            return 0

        settings = cls._get_settings()
        qs = ProjectTaskDailyStaffing.objects.select_related(
            'task', 'task__project', 'task__project__building', 'user',
        )
        if year and month:
            qs = qs.filter(work_date__year=year, work_date__month=month)

        count = 0
        for row in qs.iterator(chunk_size=500):
            task = row.task
            work_date = row.work_date
            if not work_date or not row.user_id:
                continue

            # Chỉ NV phòng Kỹ thuật — Đội ngoài không gắn OT
            if not cls._filter_ky_thuat_employee_ids([row.user_id]):
                continue

            day_str = work_date.isoformat()
            excluded = cls._normalize_date_set(task.excluded_dates)
            if day_str in excluded:
                continue

            notes_map = task.overtime_date_notes if isinstance(task.overtime_date_notes, dict) else {}
            note_entry = cls._note_entry(notes_map, day_str)
            if cls._is_ot_cleared(note_entry):
                continue
            t_from, t_to, note_text = cls._period_from_note(note_entry)
            off_day = cls._is_off_day(work_date, settings)
            is_sunday = work_date.weekday() == 6 and off_day

            if t_from and t_to:
                ot_hours, gross_hours, break_m = cls._compute_ot_hours(
                    t_from, t_to, settings, is_off_day=off_day, note_entry=note_entry,
                )
                if ot_hours <= 0:
                    continue
                row_start = datetime.combine(work_date, t_from)
                row_end = datetime.combine(work_date, t_to)
            elif off_day:
                # CN trên lịch dự án: mặc định khung HC (CN full ca trừ nghỉ theo settings)
                biz_start = settings.business_hour_start
                biz_end = settings.business_hour_end
                ot_hours, gross_hours, break_m = cls._compute_ot_hours(
                    biz_start, biz_end, settings, is_off_day=True, note_entry=note_entry,
                )
                row_start = datetime.combine(work_date, biz_start)
                row_end = datetime.combine(work_date, biz_end)
                if not note_text:
                    raw = note_entry
                    if isinstance(raw, dict):
                        note_text = (raw.get('note') or raw.get('text') or '') or None
                        if isinstance(note_text, str):
                            note_text = note_text.strip() or None
            else:
                continue

            if ot_hours <= 0:
                continue

            building_name = ''
            project = getattr(task, 'project', None)
            if project is not None:
                if project.building_id and getattr(project, 'building', None):
                    building_name = (project.building.name or '').strip()
                if not building_name:
                    building_name = (project.name or '').strip()

            code = getattr(task, 'code', None) or f'TASK-{task.pk}'
            if cls._upsert(
                employee_id=row.user_id,
                source_type=OvertimeRecord.SourceType.PROJECT_TASK,
                source_id=task.pk,
                source_code=code,
                building_name=building_name,
                work_type='project',
                work_date=work_date,
                row_start=row_start,
                row_end=row_end,
                ot_hours=ot_hours,
                is_sunday=is_sunday,
                is_after_hours=not off_day,
                note=note_text,
                gross_hours=gross_hours,
                break_minutes=break_m,
                seen=seen,
                display_seen=display_seen,
            ):
                count += 1

        logger.info('[OTSync] ProjectTasks: %d records upserted', count)
        return count

    @classmethod
    def _purge_stale(cls, year: int, month: int, keep_keys: set[tuple]) -> int:
        """Xóa OvertimeRecord trong tháng không còn khớp nguồn sau sync."""
        from app.models import OvertimeRecord

        qs = OvertimeRecord.objects.filter(work_date__year=year, work_date__month=month)
        stale_ids = []
        for rec in qs.only(
            'id', 'employee_id', 'source_type', 'source_id', 'work_date', 'manual_override',
        ).iterator():
            key = (rec.employee_id, rec.source_type, rec.source_id, rec.work_date)
            # Giữ bản ghi chỉnh tay kể cả khi nguồn tạm không khớp (tránh mất điều chỉnh)
            if rec.manual_override:
                continue
            if key not in keep_keys:
                stale_ids.append(rec.id)
        if not stale_ids:
            return 0
        deleted, _ = OvertimeRecord.objects.filter(id__in=stale_ids).delete()
        logger.info('[OTSync] Purged %d stale records for %d/%d', deleted, year, month)
        return deleted

    @classmethod
    def sync_all(cls, year: int | None = None, month: int | None = None) -> dict:
        """Chạy toàn bộ sync từ tất cả nguồn Lịch công tác (lọc theo services/ot_sync_rules.py)."""
        from app.services import ot_lock
        from app.services.ot_sync_rules import SyncRules

        if year and month and ot_lock.is_locked(year, month):
            # Tháng đã chốt OT: không quét lại Lịch công tác (giữ đúng số đã gửi kế toán)
            return {'locked': True, 'total': 0, 'purged': 0}
        _SYNC_RULES.value = SyncRules(year, month)
        try:
            return cls._sync_all(year, month)
        finally:
            _SYNC_RULES.value = None

    @classmethod
    def _sync_all(cls, year: int | None = None, month: int | None = None) -> dict:
        seen: set[tuple] = set()
        # Gộp task trùng (vd. 2 phiếu bảo trì cùng NV/ngày/công trình) — khớp Lịch công tác
        display_seen: set[tuple] = set()
        result = {
            # Sự cố trước PT để display_seen ưu tiên nguồn Incident
            'incidents': cls.sync_incidents(
                year, month, seen=seen, display_seen=display_seen,
            ),
            'personnel_tasks': cls.sync_personnel_tasks(
                year, month, seen=seen, display_seen=display_seen,
            ),
            'construction_works': cls.sync_construction_works(
                year, month, seen=seen, display_seen=display_seen,
            ),
            'repairs': cls.sync_repairs(
                year, month, seen=seen, display_seen=display_seen,
            ),
            'project_tasks': cls.sync_project_tasks(
                year, month, seen=seen, display_seen=display_seen,
            ),
        }
        result['purged'] = 0
        if year and month:
            result['purged'] = cls._purge_stale(year, month, seen)
        result['total'] = (
            result['incidents']
            + result['personnel_tasks']
            + result['construction_works']
            + result['repairs']
            + result['project_tasks']
        )
        return result


# ─────────────────────────────────────────────────────────────────────────────
# 3. KPI SCORING SERVICE
# ─────────────────────────────────────────────────────────────────────────────

class KPIScoringService:
    """
    Tính toán và lưu EmployeeKPI cho một tháng.

    Công thức điểm (tổng 100):
      - Khối lượng công việc (40đ): tổng số tasks / target_tasks * 40, capped 40
      - Giờ OT chủ động (20đ): mỗi giờ OT = 0.5đ, capped 20
      - Chuyên cần (30đ): workday_count / working_days_in_month * 30
      - Đa dạng công việc (10đ): số loại công việc khác 0 * 2.5đ

    TARGET mặc định: 20 tasks/tháng.
    Admin có thể điều chỉnh sau.
    """
    TARGET_TASKS_PER_MONTH = 20

    @classmethod
    def calculate(cls, employee_id: int, year: int, month: int) -> dict:
        """
        Tính KPI cho 1 nhân viên 1 tháng.
        Upsert kết quả vào EmployeeKPI.
        Trả về dict kết quả.
        """
        import calendar
        from app.models import (
            PersonnelTask, Repair, ProjectTaskAssignment,
            Timesheet, OvertimeRecord, EmployeeKPI,
        )

        working_days = cls._count_working_days(year, month)

        # ── Đếm công việc ────────────────────────────────────────────────
        maintenance_count = PersonnelTask.objects.filter(
            leader_id=employee_id,
            work_type__in=['maintenance', 'incident'],
            execution_date__year=year, execution_date__month=month,
            status='active',
        ).count()

        construction_count = PersonnelTask.objects.filter(
            leader_id=employee_id,
            work_type='construction',
            execution_date__year=year, execution_date__month=month,
            status='active',
        ).count()

        repair_count = Repair.objects.filter(
            execution_date__year=year, execution_date__month=month,
        ).extra(where=[f'technician_id = {employee_id} OR assigned_to_id = {employee_id}']).count()

        project_task_count = ProjectTaskAssignment.objects.filter(
            user_id=employee_id,
            task__start_date__year=year,
            task__start_date__month=month,
        ).count()

        # ── OT / Chuyên cần ──────────────────────────────────────────────
        ot_agg = (
            OvertimeRecord.objects
            .filter(employee_id=employee_id, work_date__year=year, work_date__month=month)
            .aggregate(
                total_ot=models_Sum('ot_hours'),
                sunday_count=models_Count('id', filter=models_Q(is_sunday=True)),
            )
        )
        total_ot_hours = Decimal(str(ot_agg['total_ot'] or 0))
        sunday_work_count = ot_agg['sunday_count'] or 0

        ts_agg = (
            Timesheet.objects
            .filter(employee_id=employee_id, year=year, month=month)
            .aggregate(
                workdays=models_Count('id', filter=models_Q(status='FULL')),
                half_days=models_Count('id', filter=models_Q(status__in=['MORNING', 'AFTERNOON'])),
                leave_days=models_Count('id', filter=models_Q(status='LEAVE')),
                comp_half=models_Count('id', filter=models_Q(status__in=['COMP_MORNING', 'COMP_AFTERNOON'])),
            )
        )
        # S/C mỗi cái = 0.5 ngày → đóng góp 0.5 ngày làm và 0.5 ngày phép; BS/BC = 0.5 ngày làm (nghỉ bù)
        half_count = ts_agg['half_days'] or 0
        workday_count = (ts_agg['workdays'] or 0) + half_count * 0.5 + (ts_agg['comp_half'] or 0) * 0.5
        leave_days = Decimal(str(ts_agg['leave_days'] or 0)) + Decimal(half_count) * Decimal('0.5')

        # ── Điểm thành phần ──────────────────────────────────────────────
        total_tasks = maintenance_count + construction_count + repair_count + project_task_count

        # Volume (40đ)
        volume_score = min(40.0, round(total_tasks / cls.TARGET_TASKS_PER_MONTH * 40, 2))

        # OT (20đ) — mỗi giờ OT = 0.5đ
        ot_score = min(20.0, float(total_ot_hours) * 0.5)

        # Chuyên cần (30đ)
        attendance_score = round(workday_count / working_days * 30, 2) if working_days else 0

        # Đa dạng (10đ) — mỗi loại khác 0 = 2.5đ
        diversity_score = sum([
            2.5 if maintenance_count > 0 else 0,
            2.5 if construction_count > 0 else 0,
            2.5 if repair_count > 0 else 0,
            2.5 if project_task_count > 0 else 0,
        ])

        performance_score = round(volume_score + ot_score + attendance_score + diversity_score, 2)

        score_breakdown = {
            'volume': round(volume_score, 2),
            'ot': round(ot_score, 2),
            'attendance': round(attendance_score, 2),
            'diversity': round(diversity_score, 2),
        }

        obj, _ = EmployeeKPI.objects.update_or_create(
            employee_id=employee_id,
            year=year,
            month=month,
            defaults={
                'maintenance_count': maintenance_count,
                'construction_count': construction_count,
                'repair_count': repair_count,
                'project_task_count': project_task_count,
                'total_ot_hours': total_ot_hours,
                'sunday_work_count': sunday_work_count,
                'workday_count': workday_count,
                'leave_days': leave_days,
                'performance_score': Decimal(str(performance_score)),
                'score_breakdown': score_breakdown,
            },
        )
        return {
            'employee_id': employee_id,
            'year': year,
            'month': month,
            'performance_score': performance_score,
            'score_breakdown': score_breakdown,
            'total_tasks': total_tasks,
        }

    @classmethod
    def calculate_all(cls, year: int, month: int) -> list[dict]:
        """Tính KPI cho tất cả nhân viên trong tháng. Trả về list kết quả."""
        from app.models import User
        from app.constants import UserRole
        employees = User.objects.filter(
            status='active', is_terminated=False, role=UserRole.TECHNICIAN,
        ).values_list('id', flat=True)

        results = []
        for emp_id in employees:
            try:
                result = cls.calculate(emp_id, year, month)
                results.append(result)
            except Exception:
                logger.exception('[KPI] calculate failed for employee %s', emp_id)
        return results

    @staticmethod
    def _count_working_days(year: int, month: int) -> int:
        """Đếm số ngày làm việc trong tháng (Thứ 2 → Thứ 7)."""
        import calendar
        num_days = calendar.monthrange(year, month)[1]
        return sum(
            1 for day in range(1, num_days + 1)
            if date(year, month, day).weekday() != 6
        )
