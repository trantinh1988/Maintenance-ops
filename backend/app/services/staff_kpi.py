"""
KPI nhân sự hiện trường (tab Thống kê KPI của Lịch công tác) — thang 0–100 + điểm cộng tăng ca.

Áp dụng cho 5 loại việc: Bảo trì · Sự cố · Sửa chữa · Hạng mục nhỏ (thi công nhỏ) · Dự án.
Mỗi việc có Người phụ trách (chịu trách nhiệm chính) và Người thực hiện (có tên trên lưới
phân công theo ngày). Một người có thể giữ cả hai vai trò.

Bốn phần chính (100 điểm) + điểm cộng:

  1. Chuyên cần (20đ) — có mặt làm việc đủ ngày không? (người dùng chốt 2026-11-14)
       Tính TỪNG NGÀY phải đi làm (Thứ 2 → Thứ 7 đã qua, không phải lễ), từ 3 nguồn:
         - Bảng công → phần phải có mặt: N = 1 · nghỉ phép / nghỉ bù nửa buổi (S, C, BS, BC) = 0,5 ·
           nghỉ cả ngày (P, B, H) = 0 → bỏ ngày đó (nghỉ phép không bị trừ) · vắng không phép X = có mặt 0.
         - Lưới phân công → phần có mặt thật: ca N = 1, S / C = 0,5, nhiều việc cộng lại tối đa 1;
           ngày đội làm việc mình phụ trách cũng tính có mặt (phụ trách không cần có tên trên lưới).
         - Có mặt của ngày = min(phần phải có mặt, ca trên lưới).
       Chuyên cần = Σ có mặt ÷ Σ phải có mặt. Ngày bảng công N mà không có việc trên lưới = 0
       (hiện riêng là "ngày không có việc"). Người không có bảng công (Đội ngoài) → mọi ngày phải có mặt 1.
       Làm Chủ nhật / lễ không bù vào chuyên cần (đã có điểm cộng tăng ca / khối lượng).
  2. Khối lượng việc (50đ) — làm được bao nhiêu, việc nặng hay nhẹ?
       Công làm = Σ mỗi việc có tên trên lưới: phần ngày của việc × hệ số loại việc.
       MỘT NGƯỜI MỖI NGÀY TỐI ĐA 1 NGÀY LÀM: ngày có tên ở nhiều việc mà cộng lại > 1 thì chia ngày đó
       theo tỉ lệ ca (vd. cả ngày Dự án + cả ngày Hạng mục nhỏ = 0,5 + 0,5; ba việc nửa buổi = 1/3 mỗi việc)
       — trước 2026-11-14 mỗi việc tính riêng nên một ngày có thể thành 2 ngày.
       Chuẩn: 1 công cho mỗi ngày phải đi làm. Trần 100%.
  3. Phụ trách (10đ) — điều phối đội làm việc
       Công phụ trách = Σ mỗi ngày đội (NGƯỜI KHÁC) có tên trên lưới việc mình phụ trách:
       phần ngày × hệ số quy mô đội hôm đó × hệ số phụ trách loại việc × 50%.
       Quy mô đội (số người khác hôm đó): 1 người 0,5 · 2–3 người 1,0 · ≥ 4 người 1,5.
       Phụ trách nhiều việc cùng ngày: ngày đó chia cho các việc (tổng ≤ 1 ngày điều phối).
       Không cần có tên trên lưới. Phụ trách mà làm một mình → không có công phụ trách.
       Chuẩn: 0,5 công mỗi ngày phải đi làm = phụ trách đội 2–3 người việc thường mỗi ngày.
       Người chỉ thực hiện tối đa 90 điểm (vẫn loại A).
  4. Đúng hạn (20đ) — việc tới hạn trong kỳ đã xong chưa?
       Đơn vị = từng phiếu / Công việc dự án (theo hạn của Công việc); người phụ trách dự án
       không có tên trên lưới chịu hạn kết thúc kế hoạch của dự án. Tỉ lệ có trọng số ngày công.
       Không có việc đến hạn → đủ điểm.
  +  Tăng ca (điểm cộng tối đa +10, tổng không quá 100) — nhiệt tình làm ngoài giờ
       Nguồn: giờ OT trên Bảng OT (đã duyệt). Mỗi giờ nhân hệ số TÍNH CHẤT:
         Đột xuất ×1,5 — phiếu B1 (xử lý ngay ngoài giờ, gọi ra) và B2 (ở lại xử lý phát sinh);
         Có kế hoạch ×1,0 — phiếu A (ô Tăng ca trên lưới), B3 (quản lý yêu cầu), OT theo lịch đời cũ.
       Điểm = 10 × √(giờ quy đổi ÷ mốc), tối đa 10. Mốc = 40 giờ / tháng (trần làm thêm theo
       Bộ luật Lao động 2019, Điều 107) quy theo kỳ: 40 × ngày công của kỳ ÷ 26 — cùng một mốc cho
       mọi người trong kỳ (không trừ ngày phép). Căn bậc hai: giờ đầu được nhiều điểm, càng nhiều
       càng chậm lại → 2 / 10 / 50 giờ kế hoạch trong tháng đủ = +2,2 / +5 / +10, KPI không đẩy OT
       vượt luật. Tháng nào vượt 40 giờ thực tế → cảnh báo (ot_over_limit), không cộng thêm.
       Không làm OT không bị trừ điểm.

Chỉ tính phần đã diễn ra (tới hôm nay). Kỳ dưới MIN_KPI_DAYS ngày công không chấm điểm.
Xếp loại: A ≥ 85 · B ≥ 70 · C ≥ 50 · D < 50.

Lịch sử:
- bản đầu tính "đơn vị việc" (+1 mỗi 5 ngày) → người làm cả tháng một dự án chỉ ~60% → đổi sang công.
- 2026-11-13: "Ngày công 30đ" (ngày có việc ÷ ngày khả dụng) thay bằng Chuyên cần 20đ theo bảng công
  — ngày có việc đã nằm trong khối lượng (tính hai lần), và người được giao ít việc không phải
  do họ vắng; khối lượng 40 → 50; thêm điểm cộng tăng ca.

Thông số ở đầu file — đổi tại đây, test: app/tests/test_staff_kpi.py. FE mirror: kpiModel.js.
"""
from __future__ import annotations

import math
from datetime import date, timedelta

WEIGHT_ATTENDANCE = 20
WEIGHT_OUTPUT = 50
WEIGHT_LEAD = 10
WEIGHT_COMPLETION = 20
# Điểm cộng tăng ca: tối đa +10, tổng KPI không quá 100
OT_BONUS_MAX = 10
# Mốc đủ điểm = trần làm thêm theo luật: 40 giờ / tháng (26 ngày công), quy theo số ngày công của kỳ
OT_MONTH_HOURS = 40
OT_WORKDAYS_PER_MONTH = 26
# Hệ số tính chất OT (theo nguồn của phiếu OT — OvertimeSession.ot_source)
OT_URGENT_SOURCES = frozenset({'B1', 'B2'})
OT_NATURE_WEIGHT = {'urgent': 1.5, 'planned': 1.0}
SCORE_MAX = 100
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
# Hệ số loại việc khi PHỤ TRÁCH = độ phức tạp điều phối MỘT NGÀY (quy mô đội tính riêng ở TEAM_SIZE_FACTORS):
# Dự án 1,2 (nhiều hạng mục, vật tư, nhà thầu) · Hạng mục nhỏ 1,1 (thi công) · Sự cố 1,1 (gấp) ·
# Sửa chữa 1,0 · Bảo trì 0,9 (định kỳ, có quy trình). Trước 2026-11-14 hệ số này gộp cả quy mô đội
# điển hình (Dự án 2,0) nên phụ trách 1 phụ việc trên dự án được tính như đội 11 người.
LEAD_WEIGHT = {
    'project': 1.2,
    'construction': 1.1,
    'incident': 1.1,
    'repair': 1.0,
    'maintenance': 0.9,
}
# Hệ số quy mô đội: (số người khác tối thiểu, hệ số) — xét từ trên xuống
TEAM_SIZE_FACTORS = ((4, 1.5), (2, 1.0), (1, 0.5))


def team_factor(others: int) -> float:
    for floor, factor in TEAM_SIZE_FACTORS:
        if others >= floor:
            return factor
    return 0.0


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


def _elapsed(weights: dict | None, until: date) -> float:
    total = 0.0
    for day_str, w in (weights or {}).items():
        try:
            d = date.fromisoformat(str(day_str)[:10])
        except ValueError:
            continue
        if d <= until:
            total += float(w or 0)
    return total


def apportion_days(jobs: list[dict], context: list[dict] | None = None) -> None:
    """
    Một người mỗi ngày tối đa 1 ngày làm và 1 ngày điều phối: ngày có tên ở nhiều việc mà tổng > 1
    thì chia theo tỉ lệ → job['worker_share'] / job['lead_share'].
    context = toàn bộ việc của người đó (khi `jobs` chỉ là phần đã lọc theo loại việc).
    """
    ctx = context if context is not None else jobs
    worker_tot: dict[str, float] = {}
    lead_tot: dict[str, float] = {}
    for job in ctx:
        roles = job.get('roles') or set()
        if 'worker' in roles:
            for day, w in (job.get('worker_days') or {}).items():
                worker_tot[day] = worker_tot.get(day, 0.0) + float(w or 0)
        if 'lead' in roles and not job.get('solo'):
            for day, w in (job.get('lead_days') or {}).items():
                lead_tot[day] = lead_tot.get(day, 0.0) + float(w or 0)
    for job in jobs:
        if 'worker_days' in job:
            job['worker_share'] = {
                d: float(w or 0) / max(1.0, worker_tot.get(d, 0.0)) for d, w in job['worker_days'].items()
            }
        if job.get('lead_days') is not None:
            job['lead_share'] = {
                d: float(w or 0) / max(1.0, lead_tot.get(d, 0.0)) for d, w in job['lead_days'].items()
            }


def job_worker_days(job: dict, until: date) -> float:
    """Phần ngày người này làm việc (vai trò thực hiện) tới `until`, đã chia ngày trùng."""
    if 'worker' not in (job.get('roles') or set()):
        return 0.0
    if 'worker_share' in job:
        return _elapsed(job['worker_share'], until)
    if 'worker_days' in job:
        return _elapsed(job['worker_days'], until)
    return job_days_elapsed(job, until)


def job_lead_days(job: dict, until: date) -> float:
    """
    Phần ngày điều phối = ngày người KHÁC làm việc này (lead_days, gom ở
    staff_assignment_stats_service._jobs_by_user), đã chia khi phụ trách nhiều việc cùng ngày.
    Không biết đội (phiếu cũ, không ai khác) → số ngày của việc như trước.
    """
    if 'lead' not in (job.get('roles') or set()) or job.get('solo'):
        return 0.0
    if job.get('lead_share') is not None:
        return _elapsed(job['lead_share'], until)
    if job.get('lead_days') is not None:
        return _elapsed(job['lead_days'], until)
    return job_days_elapsed(job, until)


def job_points_split(job: dict, until: date) -> tuple[float, float]:
    """(công thực hiện, công phụ trách) của một việc, tính tới `until`."""
    src = job.get('source')
    roles = job.get('roles') or set()
    # Hệ số tiến độ (kế hoạch gốc, services/work_plan.py): xong sớm ≤ ×1,25, trễ ≥ ×0,8
    factor = float(job.get('plan_factor') or 1.0)
    if 'worker_days' in job or 'worker_share' in job:
        # Có lưới: đúng phần ngày đã làm (ca nhỏ nhất 0,5 đã là đơn vị của lưới)
        worker = WORKER_WEIGHT.get(src, 1.0) * job_worker_days(job, until)
    else:
        worker = WORKER_WEIGHT.get(src, 1.0) * job_workload_days(job_worker_days(job, until))
    lead = 0.0
    if 'lead' in roles and not job.get('solo'):
        weight = LEAD_WEIGHT.get(src, 1.0) * LEAD_SHARE
        sizes = job.get('lead_team_size')
        if job.get('lead_days') is not None and sizes is not None:
            share = job.get('lead_share') or job['lead_days']
            for day_str, w in share.items():
                try:
                    d = date.fromisoformat(str(day_str)[:10])
                except ValueError:
                    continue
                if d <= until:
                    lead += float(w or 0) * team_factor(int(sizes.get(day_str, 1))) * weight
        else:
            # Phiếu cũ không có lưới / không biết đội: hệ số quy mô 1,0 như đội 2–3 người
            lead = weight * job_workload_days(job_lead_days(job, until))
    return worker * factor, lead * factor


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


def attendance_by_day(
    jobs: list[dict], workday_list: list[date], sheet_days: dict[str, str] | None, until: date,
) -> dict:
    """
    Chuyên cần theo từng ngày (xem docstring đầu file). Trả:
    need = Σ phải có mặt, present = Σ có mặt, idle = ngày phải làm cả ngày mà lưới trống,
    short = phần thiếu của ngày chỉ có nửa ca, absent = ngày vắng X.
    """
    on_grid = field_day_map(jobs, until)
    # Ngày đội làm việc mình phụ trách = có mặt (phụ trách không có tên trên lưới)
    for job in jobs:
        if 'lead' in (job.get('roles') or set()) and not job.get('solo'):
            for day, w in (job.get('lead_days') or {}).items():
                if w and float(w) > 0:
                    on_grid[day] = min(1.0, max(on_grid.get(day, 0.0), float(w)))
    need = present = idle = short = absent = 0.0
    for d in workday_list:
        if d > until:
            continue
        iso = d.isoformat()
        status = (sheet_days or {}).get(iso)
        required = 1.0 - TIMESHEET_OFF_WEIGHT.get(status, 0.0)
        if required <= 0:
            continue
        need += required
        if status == 'ABSENT':
            absent += required
            continue
        got = min(required, on_grid.get(iso, 0.0))
        present += got
        if got <= 0:
            idle += required
        elif got < required:
            short += required - got
    return {
        'need': round(need, 2), 'present': round(present, 2), 'idle': round(idle, 2),
        'short': round(short, 2), 'absent': round(absent, 2),
    }


def compute_kpi(
    *,
    jobs: list[dict],
    due_jobs: dict,
    leave_days: float,
    workdays: int,
    until: date,
    absent_days: float | None = None,
    ot_hours: float | dict = 0.0,
    workday_list: list[date] | None = None,
    sheet_days: dict[str, str] | None = None,
) -> dict:
    """
    jobs: [{source, roles:set, day_weights:{day:w}, worker_days?, lead_days?, start, end, credit_only, solo}]
    due_jobs: {key: (ngày_công, đã_xong)} hoặc {key: đã_xong} — phiếu có hạn trong kỳ (tới `until`)
    workdays: số ngày công trong kỳ đã qua (chưa trừ nghỉ phép)
    absent_days: ngày vắng không phép trên bảng công; None = người không có bảng công trong kỳ
        → chuyên cần theo ngày có việc trên lịch
    ot_hours: {'urgent', 'planned', 'months'} của ot_by_user, hoặc số giờ (coi là có kế hoạch)
    workday_list: các ngày phải đi làm (Thứ 2 – Thứ 7, không lễ) tới `until` → chuyên cần theo từng ngày
    sheet_days: {YYYY-MM-DD: mã ô bảng công} của người đó; None = không có bảng công
    """
    net_days = max(0.0, float(workdays) - float(leave_days or 0))
    too_short = net_days < MIN_KPI_DAYS
    if not any('worker_share' in j or 'lead_share' in j for j in jobs):
        apportion_days(jobs)
    field_days = round(sum(field_day_map(jobs, until).values()), 2)
    # Cộng điểm đã làm tròn của từng việc → tổng = tổng các thẻ chi tiết người dùng nhìn thấy
    splits = [job_points_split(j, until) for j in jobs]
    worker_points = round(sum(round(w, 2) for w, _l in splits), 2)
    lead_points = round(sum(round(l, 2) for _w, l in splits), 2)
    points = round(worker_points + lead_points, 2)
    target = round(OUTPUT_TARGET_PER_DAY * net_days, 2)
    lead_target = round(LEAD_TARGET_PER_DAY * net_days, 2)
    ot = ot_hours if isinstance(ot_hours, dict) else {'urgent': 0.0, 'planned': float(ot_hours or 0)}
    ot_urgent = round(float(ot.get('urgent') or 0), 2)
    ot_planned = round(float(ot.get('planned') or 0), 2)
    ot_weighted = round(
        ot_urgent * OT_NATURE_WEIGHT['urgent'] + ot_planned * OT_NATURE_WEIGHT['planned'], 2,
    )
    # Mốc giống nhau cho mọi người trong kỳ: theo ngày công của kỳ, không trừ phép
    ot_target = round(OT_MONTH_HOURS * float(workdays) / OT_WORKDAYS_PER_MONTH, 1)
    ot_over = [
        {'month': m, 'hours': round(h, 2)}
        for m, h in sorted((ot.get('months') or {}).items()) if h > OT_MONTH_HOURS
    ]
    due_list = [v if isinstance(v, tuple) else (1.0, bool(v)) for v in due_jobs.values()]
    due_total = len(due_list)
    due_done = sum(1 for _w, done in due_list if float(done) >= 1)
    due_weight = sum(w for w, _d in due_list)
    # Mỗi việc: điểm 0–1 (kế hoạch gốc: theo mức trễ; luật cũ: xong = 1) × trọng số ngày công
    weighted_rate = (sum(w * float(done) for w, done in due_list) / due_weight) if due_weight else None
    absent = None if absent_days is None else round(min(float(absent_days), net_days), 1)
    att = attendance_by_day(jobs, workday_list, sheet_days, until) if workday_list is not None else None
    if att is not None and sheet_days is not None:
        absent = att['absent']
    base = {
        'field_days': field_days,
        'workdays': int(workdays),
        'available_days': round(net_days, 1),
        'leave_days': round(float(leave_days or 0), 1),
        'absent_days': absent,
        'attendance_source': 'schedule' if (sheet_days is None if att is not None else absent is None) else 'timesheet',
        'attendance_need': att['need'] if att else None,
        'attendance_present': att['present'] if att else None,
        'idle_days': att['idle'] if att else None,
        'short_days': att['short'] if att else None,
        'output_points': points,
        'worker_points': worker_points,
        'lead_points': lead_points,
        'output_target': target,
        'lead_target': lead_target,
        'ot_hours': round(ot_urgent + ot_planned, 2),
        'ot_urgent_hours': ot_urgent,
        'ot_planned_hours': ot_planned,
        'ot_weighted': ot_weighted,
        'ot_target': ot_target,
        'ot_over_limit': ot_over,
        'due_total': due_total,
        'due_done': due_done,
        'completion_rate': round(weighted_rate * 100) if weighted_rate is not None else None,
    }

    if too_short:
        # Vẫn trả ngày / công / hoàn thành để xem, chỉ không chấm điểm và xếp loại
        return {
            **base,
            'too_short': net_days > 0,
            'min_days': MIN_KPI_DAYS,
            'score': None,
            'grade': None,
            'attendance': None,
            'utilization': None,
            'output_rate': None,
            'lead_rate': None,
            'ot_rate': None,
            'parts': None,
        }

    utilization = min(1.0, field_days / net_days)
    if att is not None:
        attendance = (att['present'] / att['need']) if att['need'] > 0 else 1.0
    else:
        attendance = utilization if absent is None else max(0.0, (net_days - absent) / net_days)
    output_rate = min(1.0, worker_points / target) if target > 0 else 0.0
    lead_rate = min(1.0, lead_points / lead_target) if lead_target > 0 else 0.0
    ot_rate = min(1.0, ot_weighted / ot_target) if ot_target > 0 else 0.0
    completion_rate = weighted_rate
    parts = {
        'attendance': round(WEIGHT_ATTENDANCE * attendance, 1),
        'output': round(WEIGHT_OUTPUT * output_rate, 1),
        'lead': round(WEIGHT_LEAD * lead_rate, 1),
        'completion': round(WEIGHT_COMPLETION * (completion_rate if completion_rate is not None else 1.0), 1),
        'ot': round(OT_BONUS_MAX * math.sqrt(ot_rate), 1),
    }
    raw = round(sum(parts.values()), 1)
    score = min(float(SCORE_MAX), raw)
    return {
        **base,
        'score': score,
        'raw_score': raw,
        'grade': grade_for(score),
        'attendance': round(attendance * 100),
        'utilization': round(utilization * 100),
        'output_rate': round(worker_points / target * 100) if target > 0 else None,
        'lead_rate': round(lead_points / lead_target * 100) if lead_target > 0 else None,
        'ot_rate': round(ot_weighted / ot_target * 100) if ot_target > 0 else None,
        'parts': parts,
    }


# Ô bảng công = nghỉ có phép (không bị trừ chuyên cần, trừ khỏi ngày phải đi làm): số ngày nghỉ
TIMESHEET_OFF_WEIGHT = {
    'LEAVE': 1.0, 'MORNING': 0.5, 'AFTERNOON': 0.5,
    'COMP': 1.0, 'COMP_MORNING': 0.5, 'COMP_AFTERNOON': 0.5,  # nghỉ bù cũng không có mặt
    'HOLIDAY': 1.0,  # H – nghỉ lễ / nghỉ bù công ty (ngày không có trong danh sách ngày lễ)
}


def timesheet_days_by_user(
    user_ids, date_from: date, date_to: date, holidays: set[date] | None = None,
) -> dict[int, dict]:
    """
    {uid: {'leave': ngày nghỉ có phép, 'absent': ngày vắng không phép (X), 'cells': số ô}}
    trên Thứ 2 → Thứ 7, bỏ ngày lễ (đã trừ khỏi ngày công). Người không có ô nào → không có trong kết quả.
    """
    from django.db.models import Q
    from app.models import Timesheet

    ids = [int(u) for u in user_ids or []]
    if not ids or date_to < date_from:
        return {}
    holidays = holidays or set()
    months = Q()
    cur = date(date_from.year, date_from.month, 1)
    while cur <= date_to:
        months |= Q(year=cur.year, month=cur.month)
        cur = date(cur.year + (cur.month // 12), cur.month % 12 + 1, 1)
    out: dict[int, dict] = {}
    rows = Timesheet.objects.filter(months, employee_id__in=ids)
    for emp_id, y, m, d, status in rows.values_list('employee_id', 'year', 'month', 'day', 'status'):
        try:
            day = date(y, m, d)
        except ValueError:
            continue
        if day < date_from or day > date_to or day.weekday() == 6 or day in holidays:
            continue
        rec = out.setdefault(emp_id, {'leave': 0.0, 'absent': 0.0, 'cells': 0, 'days': {}})
        rec['cells'] += 1
        rec['days'][day.isoformat()] = status
        if status == 'ABSENT':
            rec['absent'] += 1.0
        else:
            rec['leave'] += TIMESHEET_OFF_WEIGHT.get(status, 0.0)
    return out


def ot_by_user(user_ids, date_from: date, date_to: date) -> dict[int, dict]:
    """
    Giờ OT trên Bảng OT (OvertimeRecord) theo tính chất — tài khoản đăng nhập quy về hồ sơ nhân viên.
    {uid: {'urgent': giờ, 'planned': giờ, 'months': {'YYYY-MM': giờ}}}
    Dòng tạo từ phiếu OT ghi số phiếu trong note ("[Phiên OT] #12, #15") → đột xuất nếu có phiếu
    B1 / B2; dòng đời cũ (đồng bộ từ Lịch công tác, chỉnh tay) = có kế hoạch.
    """
    import re

    from django.db.models import Q
    from app.models import OvertimeRecord, OvertimeSession
    from app.services.overtime_sessions import RECORD_MARK

    ids = [int(u) for u in user_ids or []]
    if not ids or date_to < date_from:
        return {}
    id_set = set(ids)
    rows = list(
        OvertimeRecord.objects
        .filter(Q(employee_id__in=ids) | Q(employee__staff_profile_id__in=ids))
        .filter(work_date__gte=date_from, work_date__lte=date_to, ot_hours__gt=0)
        .values_list('employee_id', 'employee__staff_profile_id', 'work_date', 'ot_hours', 'note')
    )
    session_ids_of = {}
    all_sessions: set[int] = set()
    for i, (_e, _p, _d, _h, note) in enumerate(rows):
        if (note or '').startswith(RECORD_MARK):
            found = {int(x) for x in re.findall(r'#(\d+)', note.split('·')[0])}
            session_ids_of[i] = found
            all_sessions |= found
    source_of = dict(
        OvertimeSession.objects.filter(id__in=all_sessions).values_list('id', 'ot_source'),
    ) if all_sessions else {}

    out: dict[int, dict] = {}
    for i, (emp, profile, work_date, hours, _note) in enumerate(rows):
        uid = emp if emp in id_set else profile
        if uid is None:
            continue
        rec = out.setdefault(uid, {'urgent': 0.0, 'planned': 0.0, 'months': {}})
        urgent = any(source_of.get(sid) in OT_URGENT_SOURCES for sid in session_ids_of.get(i, ()))
        h = float(hours or 0)
        rec['urgent' if urgent else 'planned'] += h
        key = f'{work_date.year}-{work_date.month:02d}'
        rec['months'][key] = rec['months'].get(key, 0.0) + h
    return out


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
    rows = Timesheet.objects.filter(months, employee_id__in=ids, status__in=list(TIMESHEET_OFF_WEIGHT))
    for emp_id, y, m, d, status in rows.values_list('employee_id', 'year', 'month', 'day', 'status'):
        try:
            day = date(y, m, d)
        except ValueError:
            continue
        if day < date_from or day > date_to or day.weekday() == 6:
            continue
        out[emp_id] = out.get(emp_id, 0.0) + TIMESHEET_OFF_WEIGHT.get(status, 0.0)
    return out


def holidays_between(date_from: date, date_to: date) -> set[date]:
    from app.models import PublicHoliday

    return set(PublicHoliday.objects.filter(date__gte=date_from, date__lte=date_to).values_list('date', flat=True))
