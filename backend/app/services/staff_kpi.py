"""
KPI nhân sự hiện trường (tab Thống kê KPI của Lịch công tác) — thang 0–100.

Bốn thành phần, mỗi phần ứng với một cột trên bảng:

  1. Ngày công (30đ) — cột "Ngày PC": có được giao việc / ra hiện trường đủ ngày không?
       = ngày có việc (mỗi ngày lịch tối đa 1, ca sáng/chiều 0,5) ÷ ngày công khả dụng
       Ngày công khả dụng = Thứ 2 → Thứ 7 đã qua trong kỳ, trừ ngày lễ và ngày nghỉ phép
       (nghỉ phép không bị trừ điểm). Trần 100%.
  2. Khối lượng thực hiện (40đ) — cột "Công quy đổi" (phần TH): làm được bao nhiêu, nặng hay nhẹ?
       Công TH = Σ mỗi việc có THỰC HIỆN: số ngày làm (tối thiểu 1 ca = 0,5) × hệ số loại việc.
       Chuẩn: 1 công cho mỗi ngày công khả dụng. Trần 100%.
       → Người làm cả tháng trên một dự án và người làm nhiều việc ngắn đều được ghi nhận đủ.
  3. Trách nhiệm phụ trách (10đ) — cột "CV Phụ trách" / phần PT của "Công quy đổi":
       Công PT = Σ việc PHỤ TRÁCH có người khác cùng làm: số ngày của việc × hệ số phụ trách × 50%.
       Chuẩn: 0,5 công PT mỗi ngày công khả dụng (điều phối đội nửa thời gian). Trần 100%.
       Vừa phụ trách vừa làm một mình không có công PT (ô Người phụ trách bắt buộc nên việc
       một người luôn có PT = chính họ).
       Tách riêng để vai trò phụ trách luôn được cộng, kể cả khi khối lượng thực hiện đã đạt trần
       (trước đây PT nằm chung trong khối lượng nên người đã đủ việc không được ghi nhận —
       Trương Văn Nam 9/2026 phụ trách đội 8 người vẫn bằng điểm người chỉ thực hiện).
       Người chỉ thực hiện tối đa 90 điểm, vẫn đạt loại A.
  4. Hoàn thành (20đ) — cột "Hoàn thành": việc tới hạn trong kỳ đã xong chưa?
       Đơn vị = từng phiếu / Công việc (dự án tính từng Công việc WBS theo hạn của Công việc;
       quản lý dự án chịu hạn kết thúc kế hoạch của dự án). Chỉ tính phiếu có hạn trong kỳ
       (tới hôm nay) — việc dài chưa tới hạn không bị trừ.
       Tỉ lệ có trọng số ngày công: Σ ngày công phiếu đã xong ÷ Σ ngày công phiếu đến hạn,
       nên một ca nửa ngày trễ không nặng ngang một Công việc 15 ngày.
       Không có việc đến hạn → đủ điểm (không có bằng chứng chậm).

Chỉ tính phần đã diễn ra (tới hôm nay): lịch tương lai không cộng điểm.
Kỳ dưới MIN_KPI_DAYS ngày công (vd. "Hôm nay") không chấm điểm.
Xếp loại: A ≥ 85 · B ≥ 70 · C ≥ 50 · D < 50.

Lịch sử: bản đầu tính "đơn vị việc" (+1 đơn vị mỗi 5 ngày) → người làm cả tháng trên một
dự án chỉ đạt ~60% khối lượng (Trương Văn Nam 10/2026: 23 ngày = 10,5 điểm) → đổi sang công.

Thông số ở đầu file — đổi tại đây, test: app/tests/test_staff_kpi.py.
"""
from __future__ import annotations

import math
from datetime import date, timedelta

WEIGHT_UTILIZATION = 30
WEIGHT_OUTPUT = 40
WEIGHT_LEAD = 10
WEIGHT_COMPLETION = 20
# Chuẩn công phụ trách: 0,5 công PT / ngày công khả dụng
LEAD_TARGET_PER_DAY = 0.5

# Chuẩn khối lượng: 1 công quy đổi cho mỗi ngày công khả dụng
OUTPUT_TARGET_PER_DAY = 1.0
# Mỗi việc (dù chỉ vài giờ) được tính tối thiểu 1 ca = nửa ngày công
MIN_DAYS_PER_JOB = 0.5
# Người phụ trách: cộng thêm hệ số phụ trách × tỉ lệ này cho mỗi đơn vị việc
LEAD_SHARE = 0.5

# Hệ số loại việc khi THỰC HIỆN = độ nặng của MỘT NGÀY CÔNG trên loại việc đó:
# Sự cố 1,3 (gấp, ngoài kế hoạch, hay phải đi ngay) · Sửa chữa 1,15 (chẩn đoán, linh kiện) ·
# Dự án 1,1 (đội lớn, nhiều ngoài giờ) · Hạng mục nhỏ 1,0 (chuẩn) · Bảo trì 0,9 (định kỳ, có quy trình).
# Việc ngắn được tính tối thiểu 1 ca (MIN_DAYS_PER_JOB = 0,5) — đúng đơn vị ca Sáng/Chiều của lưới.
# Không dùng sàn 1 công: dữ liệu Kỹ thuật 7–10/2026 có 76% sự cố ≤ nửa ngày → sàn 1 công nâng sự cố lên
# 1,61 công / ngày làm thật, cộng trùng với hệ số 1,3 (hai sự cố một buổi thành 2 ngày công).
WORKER_WEIGHT = {
    'incident': 1.3,
    'repair': 1.15,
    'project': 1.1,
    'construction': 1.0,
    'maintenance': 0.9,
}
# Hệ số loại việc khi PHỤ TRÁCH (cộng 50% mỗi ngày công của việc, chỉ khi có người khác cùng làm)
# = công điều phối, theo quy mô đội thực tế 7–10/2026: Dự án ~11 người, Hạng mục nhỏ ~3,
# Bảo trì ~3 (định kỳ nên thấp hơn Hạng mục nhỏ), Sửa chữa ~1,5, Sự cố ~1,7.
LEAD_WEIGHT = {
    'project': 2.0,
    'construction': 1.5,
    'maintenance': 1.0,
    'repair': 0.8,
    'incident': 0.8,
}

GRADES = ((85, 'A'), (70, 'B'), (50, 'C'), (0, 'D'))

# Kỳ quá ngắn (vd. "Hôm nay") thì một việc đã đạt chuẩn, một ngày vắng là mất 30 điểm →
# chỉ chấm KPI khi có ít nhất ngần này ngày công khả dụng (≈ 1 tuần làm việc)
MIN_KPI_DAYS = 5


def grade_for(score: float | None) -> str | None:
    if score is None:
        return None
    for floor, label in GRADES:
        if score >= floor:
            return label
    return 'D'


def available_days(date_from: date, date_to: date, holidays: set[date]) -> list[date]:
    """Ngày công trong kỳ: Thứ 2 → Thứ 7, không phải ngày lễ."""
    out = []
    cur = date_from
    while cur <= date_to:
        if cur.weekday() != 6 and cur not in holidays:
            out.append(cur)
        cur += timedelta(days=1)
    return out


def job_days_elapsed(job: dict, until: date) -> float:
    """Số ngày công đã làm trên một việc, tính tới `until`."""
    weights = job.get('day_weights') or {}
    if weights:
        total = 0.0
        for day_str, w in weights.items():
            try:
                d = date.fromisoformat(str(day_str)[:10])
            except ValueError:
                continue
            if d <= until:
                total += float(w or 0)
        return total
    start, end = job.get('start'), job.get('end')
    if not start or start > until:
        return 0.0
    if job.get('credit_only'):
        return 1.0
    return float((min(end or start, until) - start).days + 1)


def job_workload_days(days: float) -> float:
    """Số công tính cho một việc: số ngày đã làm, tối thiểu MIN_DAYS_PER_JOB."""
    if days <= 0:
        return 0.0
    return max(MIN_DAYS_PER_JOB, days)


def job_points_split(job: dict, until: date) -> tuple[float, float]:
    """(công thực hiện, công phụ trách) của một việc, tính tới `until`."""
    units = job_workload_days(job_days_elapsed(job, until))
    if not units:
        return 0.0, 0.0
    roles = job.get('roles') or set()
    src = job.get('source')
    worker = WORKER_WEIGHT.get(src, 1.0) * units if 'worker' in roles else 0.0
    # Công phụ trách = điều phối người khác. Vừa PT vừa TH mà làm một mình → không có.
    lead = LEAD_WEIGHT.get(src, 1.0) * LEAD_SHARE * units if 'lead' in roles and not job.get('solo') else 0.0
    return worker, lead


def job_points(job: dict, until: date) -> float:
    return sum(job_points_split(job, until))


def field_day_map(jobs: list[dict], until: date | None = None) -> dict[str, float]:
    """
    Ngày có việc của một người: hợp các việc, mỗi ngày lịch tối đa 1 (ca sáng + chiều = 1).
    Phụ trách không có mặt trên lưới (credit_only) không tính là ngày ra hiện trường.
    """
    out: dict[str, float] = {}

    def add(day: date, w: float):
        if until and day > until:
            return
        key = day.isoformat()
        out[key] = min(1.0, out.get(key, 0.0) + w)

    for job in jobs:
        if job.get('credit_only'):
            continue
        weights = job.get('day_weights') or {}
        if weights:
            for day_str, w in weights.items():
                try:
                    d = date.fromisoformat(str(day_str)[:10])
                except ValueError:
                    continue
                if w and float(w) > 0:
                    add(d, float(w))
            continue
        start, end = job.get('start'), job.get('end')
        if not start:
            continue
        cur = start
        while cur <= (end or start):
            add(cur, 1.0)
            cur += timedelta(days=1)
    return out


def compute_kpi(
    *,
    jobs: list[dict],
    due_jobs: dict,
    leave_days: float,
    workdays: int,
    until: date,
) -> dict:
    """
    jobs: [{source, roles:set, day_weights:{day:w}, start, end, credit_only}]
    due_jobs: {key: (ngày_công, đã_xong)} hoặc {key: đã_xong} — phiếu có hạn trong kỳ (tới `until`)
    workdays: số ngày công trong kỳ đã qua (chưa trừ nghỉ phép)
    """
    net_days = max(0.0, float(workdays) - float(leave_days or 0))
    too_short = net_days < MIN_KPI_DAYS
    field_days = round(sum(field_day_map(jobs, until).values()), 2)
    # Cộng điểm đã làm tròn của từng việc → tổng = tổng các thẻ chi tiết người dùng nhìn thấy
    splits = [job_points_split(j, until) for j in jobs]
    worker_points = round(sum(round(w, 2) for w, _l in splits), 2)
    lead_points = round(sum(round(l, 2) for _w, l in splits), 2)
    points = round(worker_points + lead_points, 2)
    target = round(OUTPUT_TARGET_PER_DAY * net_days, 2)
    lead_target = round(LEAD_TARGET_PER_DAY * net_days, 2)
    due_list = [v if isinstance(v, tuple) else (1.0, bool(v)) for v in due_jobs.values()]
    due_total = len(due_list)
    due_done = sum(1 for _w, done in due_list if done)
    due_weight = sum(w for w, _d in due_list)
    weighted_rate = (sum(w for w, done in due_list if done) / due_weight) if due_weight else None

    if too_short:
        # Vẫn trả ngày / điểm việc / hoàn thành để xem, chỉ không chấm điểm và xếp loại
        return {
            'too_short': net_days > 0,
            'min_days': MIN_KPI_DAYS,
            'score': None,
            'grade': None,
            'field_days': field_days,
            'available_days': round(net_days, 1),
            'leave_days': round(float(leave_days or 0), 1),
            'utilization': None,
            'output_points': points,
            'worker_points': worker_points,
            'lead_points': lead_points,
            'output_target': target,
            'lead_target': lead_target,
            'output_rate': None,
            'lead_rate': None,
            'due_total': due_total,
            'due_done': due_done,
            'completion_rate': round(weighted_rate * 100) if weighted_rate is not None else None,
            'parts': None,
        }

    utilization = min(1.0, field_days / net_days)
    output_rate = min(1.0, worker_points / target) if target > 0 else 0.0
    lead_rate = min(1.0, lead_points / lead_target) if lead_target > 0 else 0.0
    completion_rate = weighted_rate
    parts = {
        'utilization': round(WEIGHT_UTILIZATION * utilization, 1),
        'output': round(WEIGHT_OUTPUT * output_rate, 1),
        'lead': round(WEIGHT_LEAD * lead_rate, 1),
        'completion': round(WEIGHT_COMPLETION * (completion_rate if completion_rate is not None else 1.0), 1),
    }
    score = round(sum(parts.values()), 1)
    return {
        'score': score,
        'grade': grade_for(score),
        'field_days': field_days,
        'available_days': round(net_days, 1),
        'leave_days': round(float(leave_days or 0), 1),
        'utilization': round(utilization * 100),
        'output_points': points,
        'worker_points': worker_points,
        'lead_points': lead_points,
        'output_target': target,
        'lead_target': lead_target,
        'output_rate': round(worker_points / target * 100) if target > 0 else None,
        'lead_rate': round(lead_points / lead_target * 100) if lead_target > 0 else None,
        'due_total': due_total,
        'due_done': due_done,
        'completion_rate': round(completion_rate * 100) if completion_rate is not None else None,
        'parts': parts,
    }


def leave_days_by_user(user_ids, date_from: date, date_to: date) -> dict[int, float]:
    """Ngày nghỉ phép trên bảng công (X = 1, S/C = 0,5) — chỉ người thuộc bảng công có dữ liệu."""
    from django.db.models import Q
    from app.models import Timesheet

    ids = [int(u) for u in user_ids or []]
    if not ids or date_to < date_from:
        return {}
    months = Q()
    cur = date(date_from.year, date_from.month, 1)
    while cur <= date_to:
        months |= Q(year=cur.year, month=cur.month)
        cur = date(cur.year + (cur.month // 12), cur.month % 12 + 1, 1)
    out: dict[int, float] = {}
    rows = Timesheet.objects.filter(months, employee_id__in=ids, status__in=[
        'LEAVE', 'MORNING', 'AFTERNOON', 'COMP', 'COMP_MORNING', 'COMP_AFTERNOON',  # nghỉ bù cũng không có mặt
    ])
    for emp_id, y, m, d, status in rows.values_list('employee_id', 'year', 'month', 'day', 'status'):
        try:
            day = date(y, m, d)
        except ValueError:
            continue
        if day < date_from or day > date_to or day.weekday() == 6:
            continue
        out[emp_id] = out.get(emp_id, 0.0) + (1.0 if status in ('LEAVE', 'COMP') else 0.5)
    return out


def holidays_between(date_from: date, date_to: date) -> set[date]:
    from app.models import PublicHoliday

    return set(PublicHoliday.objects.filter(date__gte=date_from, date__lte=date_to).values_list('date', flat=True))
