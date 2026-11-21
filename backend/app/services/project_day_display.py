"""
Cách hiển thị MỘT việc «Dự án» trong ngày — một nguồn cho Lịch công tác (`work_schedule_board`),
lịch hôm nay của Dashboard (`dashboard_schedule_today`) và thanh «Đội kỹ thuật hôm nay».

Trước 2026-11-19 ba nơi lệch nhau: Lịch công tác lấy trạng thái Công việc đầu tiên (0% → «Chờ thực
hiện», thanh timeline nét đứt «Chờ») trong khi Dashboard / Bảng công việc theo trạng thái dự án
(«Đang thực hiện»); tiêu đề không có mã dự án, không có hệ thống.

Luật (cùng `staff_task_service._project_staff_status` của Bảng công việc):
  Lập kế hoạch → Chờ thực hiện · Đang thực hiện → Đang làm · Chờ nghiệm thu → Chờ nghiệm thu ·
  Đã nghiệm thu / Đã đóng → Hoàn thành · Đã hủy → Đã hủy.
Tiêu đề = mã dự án (kèm tên khi tên khác tên công trình), hệ thống = cùng cách tách của Bảng công việc.
Giờ = theo ca trên lưới + giờ hành chính của Cài đặt OT ngày đó (`shift_label`), vì Công việc dự án chỉ có ngày.
"""
from __future__ import annotations

PROJECT_DAY_STATUS = {
    'planning': 'pending',
    'in_progress': 'in_progress',
    'pending_acceptance': 'pending_acceptance',
    'accepted': 'completed',
    'closed': 'completed',
    'cancelled': 'cancelled',
}

DAY_STATUS_LABELS = {
    'pending': 'Chờ thực hiện',
    'in_progress': 'Đang làm',
    'pending_acceptance': 'Chờ nghiệm thu',
    'completed': 'Hoàn thành',
    'cancelled': 'Đã hủy',
}


def project_day_status(project_status: str | None) -> str:
    return PROJECT_DAY_STATUS.get((project_status or '').strip(), 'in_progress')


def project_day_label(project_status: str | None) -> str:
    return DAY_STATUS_LABELS[project_day_status(project_status)]


def _shift_code(shifts) -> str:
    values = {str(s or 'full').strip().lower() for s in shifts or []} or {'full'}
    return 'BS' if values == {'am'} else 'BC' if values == {'pm'} else 'B'


def day_hours(day=None) -> dict | None:
    """Khung ca của một ngày theo bản **Cài đặt OT** hiệu lực ngày đó (phút trong ngày):
    {'full': (vào, ra), 'am': (vào, đầu nghỉ trưa), 'pm': (hết nghỉ trưa, ra)}. T2–T6 / T7 khung riêng
    (T7 08:00–16:00 khi Cài đặt OT đặt vậy); CN / T7 không có giờ HC dùng khung T2–T6.
    Một nguồn cho Lịch công tác, Việc hôm nay và timeline «Đội kỹ thuật hôm nay». None = không đọc được."""
    try:
        from app.services import ot_calc, ot_policy
        from app.services.ot_convert import shift_windows

        policy = ot_policy.policy_for(day)
        windows = ot_calc.business_windows(day, policy) if day else []
        if not windows:
            windows = sorted((ot_calc.hm(a), ot_calc.hm(b)) for a, b in (policy.weekday_hours or []))
        lunch = ot_calc.hm(policy.lunch_start), ot_calc.hm(policy.lunch_end)
        out = {}
        for key, code in (('full', 'B'), ('am', 'BS'), ('pm', 'BC')):
            parts = shift_windows(windows, lunch[0], lunch[1], code)
            if parts:
                out[key] = (parts[0][0], parts[-1][1])
    except Exception:
        return None
    if 'full' not in out:
        return None
    out.setdefault('am', out['full'])
    out.setdefault('pm', out['full'])
    return out


def shift_window(shifts, day=None):
    """Khung giờ của việc trong ngày theo ca trên lưới + giờ hành chính của bản **Cài đặt OT** hiệu lực
    ngày đó (chỉ S = phần trước nghỉ trưa, chỉ C = phần sau, còn lại = cả khung — cùng `ot_convert.shift_windows`
    của ca nghỉ bù). Trả (phút bắt đầu, phút kết thúc) hoặc None khi không đọc được khung giờ."""
    hours = day_hours(day)
    if not hours:
        return None
    return hours[{'BS': 'am', 'BC': 'pm'}.get(_shift_code(shifts), 'full')]


DEFAULT_DAY_WINDOW = (8 * 60, 17 * 60)


def _minute_on(value, day):
    """Phút trong ngày của mốc giờ phiếu nếu nằm đúng ngày `day` và có giờ (00:00 = chỉ có ngày → None)."""
    if value is None or not hasattr(value, 'hour'):
        return None
    from django.utils import timezone

    if timezone.is_aware(value):
        value = timezone.localtime(value)
    if value.date() != day or (value.hour == 0 and value.minute == 0):
        return None
    return value.hour * 60 + value.minute


def day_range(day, start=None, end=None, shifts=None) -> tuple[int, int]:
    """Khoảng giờ của MỘT việc trong ngày `day` (phút): ngày đầu lấy giờ bắt đầu của phiếu, ngày cuối lấy giờ
    kết thúc của phiếu; phía còn lại (và mọi ngày ở giữa) theo khung ca trên lưới của Cài đặt OT ngày đó
    (`shift_window`). Trước 2026-11-21 phía còn lại viết cứng 08:00–17:00 nên Thứ 7 vẫn hiện tới 17:00."""
    ws, we = shift_window(shifts, day) or DEFAULT_DAY_WINDOW
    s = _minute_on(start, day)
    e = _minute_on(end, day)
    lo = s if s is not None else ws
    hi = e if e is not None and e > lo else we
    if hi < lo:
        hi = lo
    return lo, hi


def range_label(window) -> str | None:
    if not window:
        return None
    lo, hi = window
    return f'{_hhmm(lo)}–{_hhmm(hi)}' if hi > lo else f'từ {_hhmm(lo)}'


def _hhmm(minutes: int) -> str:
    return f'{minutes // 60:02d}:{minutes % 60:02d}'


def shift_label(shifts, day=None) -> str:
    """Giờ hiển thị của việc Dự án (chỉ có ngày, không có giờ): theo ca trên lưới và giờ hành chính của
    Cài đặt OT — «08:00–11:30» (chỉ ca sáng), «13:00–17:00» (chỉ ca chiều), «08:00–17:00» (còn lại).
    Không đọc được Cài đặt OT → «Ca sáng» / «Ca chiều» / «Cả ngày»."""
    window = shift_window(shifts, day)
    if window:
        return f'{_hhmm(window[0])}–{_hhmm(window[1])}'
    values = {str(s or 'full').strip().lower() for s in shifts or []} or {'full'}
    if values == {'am'}:
        return 'Ca sáng'
    if values == {'pm'}:
        return 'Ca chiều'
    return 'Cả ngày'


def project_title(code: str | None, name: str | None, site_name: str | None) -> str:
    code = (code or '').strip()
    name = (name or '').strip()
    site = (site_name or '').strip()
    if code and name and name.casefold() != site.casefold():
        return f'{code} · {name}'
    return code or name or site


def project_display(project_ids) -> dict[int, dict]:
    """{project_id: {code, name, site_name, status, status_label, systems: [..]}}"""
    from app.models import Project, ProjectItem
    from app.services.staff_task_service import _project_system_names

    ids = {int(pid) for pid in project_ids or [] if pid}
    if not ids:
        return {}
    items: dict[int, list] = {}
    for pid, name in ProjectItem.objects.filter(phase__project_id__in=ids).values_list('phase__project_id', 'name'):
        items.setdefault(pid, []).append(name)
    out = {}
    for pid, code, name, status, scope, building_name, typed_name in Project.objects.filter(id__in=ids).values_list(
        'id', 'code', 'name', 'status', 'work_scope', 'building__name', 'building_name',
    ):
        site = (building_name or typed_name or '').strip()
        out[pid] = {
            'code': (code or '').strip(),
            'name': (name or '').strip(),
            'site_name': site,
            'title': project_title(code, name, site or name),
            'status': project_day_status(status),
            'status_label': project_day_label(status),
            'systems': _project_system_names(scope, items.get(pid, [])),
        }
    return out
