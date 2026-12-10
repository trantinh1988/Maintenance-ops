"""Phiếu di chuyển: giờ đi tới công trình ở xa / đi tiếp công trình khác / về lại công ty
(người dùng chốt 2026-11-19, chuyến nhiều chặng 2026-11-25).

Ví dụ: công trình ở tỉnh bắt đầu 20/11, đội đi từ 22:00 tối 19/11 tới 06:00 sáng 20/11 → 8 giờ di chuyển × 1.
Hai mô hình chính: Công ty → A → (xong A) → Về; Công ty → A → (xong A) → B → (xong B) → … → Về.

Luật:
- Mỗi CHẶNG là một phiếu OT nguồn T1 (Di chuyển đi — từ công ty hoặc đi tiếp từ công trình trước) / T2 (Di chuyển
  về công ty) gắn với việc (Bảo trì, Sự cố, Sửa chữa, Hạng mục nhỏ, Dự án — dự án không bắt buộc chọn Công việc).
  Cùng vòng đời phiếu OT: Chưa bắt đầu → 🚐 Bắt đầu di chuyển (ảnh) → 📍 Đã đến nơi (ảnh) → từng người xác nhận →
  duyệt. Giờ = lúc máy chủ nhận ảnh.
- Giờ tính (ot_calc.travel_split), áp cho từng chặng: ngày làm việc chỉ phần trước giờ vào ca sáng / sau giờ hết ca
  chiều; ngày nghỉ hằng tuần / lễ tính cả khoảng; hệ số 1 mọi loại ngày; không phụ cấp đêm; làm tròn như OT.
  Thời gian làm ở công trình giữa hai chặng không phải giờ di chuyển (làm ngoài giờ = phiếu OT thường của việc đó).
- Đi ngay, duyệt sau: người phụ trách tự lập / tự bắt đầu → Duyệt sau. Quản lý (người duyệt OT / Sửa Bảng công việc /
  Sửa module nguồn) lập trước → Đã duyệt trước. Bấm đi ngay mà đã có phiếu lập trước cùng chiều → bắt đầu phiếu đó.
- Vị trí TỪNG NGƯỜI suy từ chặng mới nhất của chính họ (`last_legs`): không có / chặng cuối là T2 = ở công ty;
  chặng cuối là T1 = ở ngoài (đã lập, đang đi, hoặc ở công trình của việc đó). T1 khi đang ở công trình A = «Đi
  tiếp» A → B (điểm xuất phát lấy từ chặng trước — `routes_for`; đã làm ở công trình khác sau chặng trước mà không lập
  chặng thì từ công trình đó — `_worked_after`). Chặng hủy vì nằm trọn giờ hành chính vẫn tính là
  đã đến nơi (0 giờ). Chặng đi quá STALE_DAYS ngày mà chưa có chặng về = coi như đã về (không tính giờ).
- Chặng Về chỉ cho người đang ở ngoài, gắn với việc cuối; việc đã Hoàn thành vẫn được trong NGÀY hoàn thành
  (`lead_task(allow_done=True)`). Chặng đi chỉ tới việc đang mở.
- Người đi = người có tên trên lưới của việc (mọi ngày) + người phụ trách + người đang ở công trình của việc, còn
  làm việc, phòng được tính OT. Đội tách nhóm = mỗi nhóm một phiếu, người phụ trách việc tương ứng bấm.
- Không ghi OvertimeRecord → không quy đổi nghỉ bù, không cộng điểm KPI Tăng ca; Bảng OT có cột Giờ di chuyển riêng.
"""
from __future__ import annotations

from datetime import datetime, time, timedelta

from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from app.models import (
    OvertimeSession,
    OvertimeSessionEvent,
    OvertimeSessionMember,
    ProjectTask,
    ProjectTaskDailyStaffing,
    StaffTask,
    User,
)
from app.services import overtime_sessions as ot
from app.services.staff_task_service import executor_rows, task_subject_ids

OUT = OvertimeSession.SOURCE_TRAVEL_OUT
BACK = OvertimeSession.SOURCE_TRAVEL_BACK
DIRECTIONS = {'out': OUT, 'back': BACK, OUT: OUT, BACK: BACK}
DIRECTION_LABELS = {OUT: 'Di chuyển đi', BACK: 'Di chuyển về'}
DIRECTION_TARGET = {OUT: 'đến công trình', BACK: 'về công ty'}
OFFICE = 'Công ty'
STALE_DAYS = 7          # chặng đi quá số ngày này mà chưa có chặng về = coi như đã về
LOOKBACK_DAYS = 60      # chỉ đọc chặng trong khoảng này (giới hạn truy vấn)
DATE_MIN = datetime.min.date()
DATE_MAX = datetime.max.date()
REUSE_HOURS = 12        # bấm đi ngay: phiếu lập trước cùng chiều có giờ dự kiến trong ±12 giờ = dùng phiếu đó


def direction_of(value):
    source = DIRECTIONS.get((value or '').strip())
    if source is None:
        raise ot.OvertimeError('Chọn chiều di chuyển: đi hoặc về.')
    return source


def _project_task(source_type, source_id, project_task_id):
    if source_type != StaffTask.SOURCE_PROJECT or not project_task_id:
        return None
    task = ProjectTask.objects.filter(pk=project_task_id, project_id=source_id).first()
    if task is None:
        raise ot.OvertimeError('Không tìm thấy Công việc của dự án.')
    return task


def _grid_days(source_type, source_id, project_task=None):
    """{ngày: {user_id}} trên lưới phân công của việc (mọi ngày). Dự án không chọn Công việc = mọi Công việc."""
    days = {}
    if source_type == StaffTask.SOURCE_PROJECT:
        rows = ProjectTaskDailyStaffing.objects.filter(task__project_id=source_id)
        if project_task is not None:
            rows = rows.filter(task=project_task)
        pairs = rows.values_list('work_date', 'user_id')
    else:
        pairs = ((day, user_id) for _key, day, user_id in executor_rows({source_type: {source_id}}))
    for day, user_id in pairs:
        days.setdefault(day, set()).add(user_id)
    return days


# ---------------------------------------------------------------- việc + người phụ trách

def done_today(task, now=None):
    """Việc đã Hoàn thành trong hôm nay (mốc cho chặng Về công ty sau khi xong — người dùng chốt 2026-11-25)."""
    if task is None or task.status != StaffTask.STATUS_DONE:
        return False
    at = task.completed_at or task.updated_at
    return at is not None and timezone.localtime(at).date() == timezone.localtime(now or timezone.now()).date()


def _pick_task(qs, allow_done, now):
    task = qs.filter(status__in=StaffTask.OPEN_STATUSES).order_by('-id').first()
    if task is not None or not allow_done:
        return task
    task = qs.filter(status=StaffTask.STATUS_DONE).order_by('-completed_at', '-id').first()
    return task if done_today(task, now) else None


def lead_task(user, source_type, source_id, *, allow_done=False, now=None):
    """StaffTask của người phụ trách (người xem) trên việc: đang mở, hoặc (allow_done) đã xong hôm nay."""
    qs = StaffTask.objects.filter(source_type=source_type, source_id=source_id, assignee_id__in=task_subject_ids(user))
    return _pick_task(qs, allow_done, now)


def source_lead(source_type, source_id, *, allow_done=False, now=None):
    """Người phụ trách của việc (StaffTask đang mở, hoặc đã xong hôm nay khi allow_done)."""
    qs = StaffTask.objects.filter(source_type=source_type, source_id=source_id).select_related('assignee')
    task = _pick_task(qs, allow_done, now)
    return task.assignee if task is not None else None


def usable_task(task, direction, now=None):
    """StaffTask dùng được cho chiều này: đi = việc đang mở; về = đang mở hoặc đã xong hôm nay."""
    if task is None:
        return False
    if task.status in StaffTask.OPEN_STATUSES:
        return True
    return direction == BACK and done_today(task, now)


def can_plan(user, source_type, source_id):
    """Quản lý lập phiếu di chuyển trước (Đã duyệt trước): người duyệt OT, Sửa Bảng công việc, hoặc Sửa module nguồn."""
    from app.services import ot_requests
    from app.services.ot_plan import KIND_MODULES
    from app.permissions import user_has_module_action

    if ot_requests.can_request(user):
        return True
    modules = KIND_MODULES.get(source_type) or ()
    if isinstance(modules, str):
        modules = (modules,)
    return any(user_has_module_action(user, module, 'edit') for module in modules)


def trips(source_type, source_id, project_task_id=None):
    qs = OvertimeSession.objects.filter(source_type=source_type, source_id=source_id, ot_source__in=ot.TRAVEL_SOURCES)
    if project_task_id:
        qs = qs.filter(project_task_id=project_task_id)
    return qs


# ---------------------------------------------------------------- vị trí từng người (chặng)

def _leg_time(member):
    session = member.session
    return member.started_at or session.started_at or session.planned_start or session.created_at


def _leg_key(member):
    return (_leg_time(member), member.session_id)


def _counts(member):
    """Chặng còn hiệu lực cho vị trí: bỏ phiếu hủy thật (trừ hủy vì nằm trọn giờ hành chính — vẫn đã đến nơi),
    phiếu chưa bắt đầu bị từ chối, và người bị cờ «Quên bấm Bắt đầu» (chuyến không diễn ra)."""
    session = member.session
    if session.status == OvertimeSession.STATUS_CANCELLED and session.cancel_reason != ot.TRAVEL_NONE_REASON:
        return False
    if session.status == OvertimeSession.STATUS_PLANNED and session.approval == OvertimeSession.APPROVAL_REJECTED:
        return False
    return ot.FLAG_MISSING_START not in (member.flags or [])


def _legs(user_ids, since):
    """{user_id: [chặng, mới nhất trước]} — chặng = thành viên phiếu T1 / T2 tạo từ `since`."""
    rows = OvertimeSessionMember.objects.filter(
        user_id__in=set(user_ids), session__ot_source__in=ot.TRAVEL_SOURCES, session__created_at__gte=since,
    ).select_related('session', 'session__staff_task', 'session__project_task')
    out = {}
    for member in rows:
        if _counts(member):
            out.setdefault(member.user_id, []).append(member)
    for legs in out.values():
        legs.sort(key=_leg_key, reverse=True)
    return out


def _latest(legs, *, before=None, now=None):
    """Chặng mới nhất (trước mốc `before` nếu có); chặng đi quá STALE_DAYS so với mốc = coi như đã về (None)."""
    anchor = before[0] if before is not None else (now or timezone.now())
    for leg in legs or ():
        if before is not None and _leg_key(leg) >= before:
            continue
        if leg.session.ot_source == OUT and _leg_time(leg) < anchor - timedelta(days=STALE_DAYS):
            return None
        return leg
    return None


def last_legs(user_ids, now=None):
    """{user_id: chặng cuối hoặc None (ở công ty)}."""
    now = now or timezone.now()
    ids = {pk for pk in user_ids if pk}
    legs = _legs(ids, now - timedelta(days=LOOKBACK_DAYS)) if ids else {}
    return {pk: _latest(legs.get(pk), now=now) for pk in ids}


def is_outside(leg):
    """Đang ở ngoài: chặng cuối là chặng đi (đã lập chưa đi, đang đi, hoặc đã đến)."""
    return leg is not None and leg.session.ot_source == OUT


def _job_of(leg):
    return (leg.session.source_type, leg.session.source_id) if leg is not None else None


def at_job(leg, source_type, source_id):
    """Đang ở ngoài và chặng cuối đi tới chính việc này."""
    return is_outside(leg) and _job_of(leg) == (source_type, source_id)


def place_of(session):
    """Tên ngắn của nơi đến (công trình / tên việc) cho chuỗi chặng «A → B»."""
    task = session.staff_task
    place = (getattr(task, 'site_name', '') or getattr(task, 'title', '') or '').strip()
    return place or ot.source_label(session)


def _arrived(leg):
    """Giờ đến nơi của chặng (ảnh Đã đến nơi), chưa đến = giờ khởi hành."""
    return leg.left_at or leg.session.ended_at or _leg_time(leg)


def _grid_jobs(user_ids, day_from, day_to):
    """{user_id: {(nguồn, id): {ngày}}} — việc có tên người trên lưới phân công trong khoảng ngày."""
    from app.models import (
        ConstructionWorkDailyStaffing,
        PersonnelTaskDailyStaffing,
        RepairDailyStaffing,
    )

    out = {}
    if not user_ids:
        return out
    span = {'user_id__in': set(user_ids), 'work_date__gte': day_from, 'work_date__lte': day_to}

    def add(user_id, kind, source_id, day):
        if user_id and source_id and day:
            out.setdefault(user_id, {}).setdefault((kind, source_id), set()).add(day)

    for user_id, sid, day in ConstructionWorkDailyStaffing.objects.filter(**span).values_list(
            'user_id', 'construction_work_id', 'work_date'):
        add(user_id, StaffTask.SOURCE_CONSTRUCTION, sid, day)
    for user_id, sid, incident_id, work_type, day in PersonnelTaskDailyStaffing.objects.filter(
            **span, personnel_task__work_type__in=('maintenance', 'incident')).values_list(
            'user_id', 'personnel_task_id', 'personnel_task__incident_id', 'personnel_task__work_type', 'work_date'):
        if work_type == 'incident':
            add(user_id, StaffTask.SOURCE_INCIDENT, incident_id, day)
        else:
            add(user_id, StaffTask.SOURCE_MAINTENANCE, sid, day)
    for user_id, sid, day in RepairDailyStaffing.objects.filter(**span).values_list('user_id', 'repair_id', 'work_date'):
        add(user_id, StaffTask.SOURCE_REPAIR, sid, day)
    for user_id, sid, day in ProjectTaskDailyStaffing.objects.filter(**span).values_list(
            'user_id', 'task__project_id', 'work_date'):
        add(user_id, StaffTask.SOURCE_PROJECT, sid, day)
    return out


def _site_names(keys):
    """{(nguồn, id): tên công trình} theo StaffTask của việc (dòng mới nhất có tên)."""
    if not keys:
        return {}
    query = Q()
    for kind, sid in keys:
        query |= Q(source_type=kind, source_id=sid)
    names = {}
    for kind, sid, site, title in StaffTask.objects.filter(query).order_by('-id').values_list(
            'source_type', 'source_id', 'site_name', 'title'):
        name = (site or title or '').strip()
        if name and (kind, sid) not in names:
            names[(kind, sid)] = name
    return names


def _office_window(prev, depart):
    """Khung tìm việc đã làm khi người đó đang được tính «ở công ty» (chưa có chặng / chặng cuối là về): chỉ trong
    ngày khởi hành. Trả (mốc bắt đầu, ngày lưới được tính).

    Lưới ngày khởi hành chỉ là bằng chứng khi khởi hành từ đầu giờ hành chính của ngày làm việc trở đi (đi trước giờ
    vào ca = đi thẳng từ công ty / nhà) và chưa có chặng về công ty trong ngày đó (về rồi mới đi = từ Công ty)."""
    local = timezone.localtime
    depart_local = local(depart)
    day = depart_local.date()
    start = depart_local.replace(hour=0, minute=0, second=0, microsecond=0)
    if prev is not None:
        arrived = _arrived(prev)
        if local(arrived).date() == day:
            return max(start, arrived), set()
    try:
        from app.services import ot_calc, ot_policy

        policy = ot_policy.policy_for(day)
        holidays = set(ot_policy.holidays_between(day, day))
        if ot_calc.day_type(day, policy, holidays) != ot_calc.NORMAL:
            return start, set()
        windows = ot_calc.business_windows(day, policy)
    except Exception:
        windows = []
    if not windows or depart_local.hour * 60 + depart_local.minute < windows[0][0]:
        return start, set()
    return start, {day}


def _worked_after(items):
    """Việc người đó LÀM sau chặng trước mà không lập chặng di chuyển (đi trong giờ hành chính — người dùng báo
    2026-12-10: Phan Rí Cửa → Phan Thiết rồi tối Phan Thiết → Lagi; Công ty → A trong giờ rồi tối A → B).
    items = [(khóa, người, chặng trước hoặc None, giờ khởi hành, việc đến hoặc None)]; trả {khóa: (nguồn, id)} của việc
    làm gần nhất trước giờ khởi hành, khác việc của chặng trước và việc đến.

    Đang ở ngoài (chặng trước là chặng đi): có tên trên lưới từ ngày sau ngày đến nơi tới ngày khởi hành. Đang ở công
    ty: chỉ lưới của ngày khởi hành (`_office_window`). Cả hai: hoặc phiếu người đó phụ trách đã Hoàn thành trong khoảng
    (mốc bắt đầu, khởi hành] mà ngày hoàn thành người đó có tên trên lưới của việc (bấm Hoàn thành từ xa không tính).
    Cùng ngày: việc xong muộn nhất đứng trước."""
    local = timezone.localtime
    rows = []
    for rid, person, prev, depart, target in items:
        if person is None or depart is None:
            continue
        if is_outside(prev):
            start_day = local(_arrived(prev)).date()
            days = None  # mọi ngày trong (start_day, ngày khởi hành]
            start = _leg_time(prev)
            skip = {_job_of(prev), target}
            lo = start_day
        else:
            start, days = _office_window(prev, depart)
            skip = {target}
            lo = local(depart).date()
            start_day = None
        rows.append((rid, person, depart, start, start_day, days, skip, lo))
    if not rows:
        return {}
    users = {row[1].id for row in rows}
    day_from = min(row[7] for row in rows)
    day_to = max(local(row[2]).date() for row in rows)
    grid = _grid_jobs(users, day_from, day_to) if day_from <= day_to else {}
    since = min(row[3] for row in rows)
    until = max(row[2] for row in rows)
    done = {}
    subjects = {row[1].id: set(task_subject_ids(row[1])) for row in rows}
    all_subjects = set().union(*subjects.values()) if subjects else set()
    for task in StaffTask.objects.filter(
            assignee_id__in=all_subjects, status=StaffTask.STATUS_DONE,
            completed_at__gt=since, completed_at__lte=until).only(
            'assignee_id', 'source_type', 'source_id', 'completed_at'):
        done.setdefault(task.assignee_id, []).append(task)
    out = {}
    for rid, person, depart, start, start_day, days, skip, _lo in rows:
        depart_day = local(depart).date()
        scores = {}
        for key, worked_days in (grid.get(person.id) or {}).items():
            if days is None:
                inside = [d for d in worked_days if start_day < d <= depart_day]
            else:
                inside = [d for d in worked_days if d in days]
            if inside and key not in skip:
                scores[key] = max(scores.get(key, (DATE_MIN, None)), (max(inside), None), key=_rank)
        for assignee_id in subjects.get(person.id, ()):
            for task in done.get(assignee_id, ()):
                key = (task.source_type, task.source_id)
                if key in skip or not (start < task.completed_at <= depart):
                    continue
                if local(task.completed_at).date() not in (grid.get(person.id) or {}).get(key, ()):
                    continue  # xác nhận từ xa / xác nhận thay: không phải bằng chứng có mặt
                scores[key] = max(scores.get(key, (DATE_MIN, None)), (local(task.completed_at).date(),
                                                                       task.completed_at), key=_rank)
        if scores:
            out[rid] = max(scores, key=lambda k: _rank(scores[k]))
    return out



def _rank(score):
    day, at = score
    return (day, at is not None, at or datetime.min.replace(tzinfo=timezone.get_current_timezone()))


def routes_for(members):
    """{member.id: (từ, đến)}: đến = nơi của việc (chặng đi) / Công ty (chặng về); từ = nơi đến của chặng đi liền
    trước của chính người đó (chưa có chặng về), không có = Công ty. Sau chặng trước đã làm việc ở công trình khác mà
    không lập chặng (đi trong giờ hành chính — `_worked_after`; đang ở công ty thì chỉ xét ngày khởi hành) thì từ =
    công trình đó."""
    members = [m for m in members if m.session.ot_source in ot.TRAVEL_SOURCES]
    if not members:
        return {}
    since = min(_leg_time(m) for m in members) - timedelta(days=LOOKBACK_DAYS)
    legs = _legs({m.user_id for m in members}, since)
    previous = {m.id: _latest(legs.get(m.user_id), before=_leg_key(m)) for m in members}
    worked = _worked_after([
        (m.id, m.user, previous[m.id], _leg_time(m),
         (m.session.source_type, m.session.source_id) if m.session.ot_source == OUT else None)
        for m in members
    ])
    names = _site_names(set(worked.values()))
    out = {}
    for member in members:
        prev = previous[member.id]
        origin = place_of(prev.session) if is_outside(prev) else OFFICE
        if member.id in worked:
            origin = names.get(worked[member.id]) or origin
        target = place_of(member.session) if member.session.ot_source == OUT else OFFICE
        out[member.id] = (origin, target)
    return out


def route_text(route):
    return f'{route[0]} → {route[1]}' if route else ''


def _people_at_job(source_type, source_id, now=None):
    """Người đang ở ngoài mà chặng cuối đi tới việc này."""
    now = now or timezone.now()
    ids = set(OvertimeSessionMember.objects.filter(
        session__source_type=source_type, session__source_id=source_id, session__ot_source=OUT,
        session__created_at__gte=now - timedelta(days=LOOKBACK_DAYS),
    ).values_list('user_id', flat=True))
    return {pk for pk, leg in last_legs(ids, now).items() if at_job(leg, source_type, source_id)}


def candidates(source_type, source_id, lead, *, project_task=None, direction=OUT, now=None):
    """Người được chọn: lưới của việc (mọi ngày) + người phụ trách + người đang ở công trình của việc, còn làm việc,
    tính OT. Chiều về chỉ người đang ở ngoài."""
    now = now or timezone.now()
    days = _grid_days(source_type, source_id, project_task)
    ids = set().union(*days.values()) if days else set()
    if lead is not None:
        ids.add(ot._person_id(lead))
    ids |= _people_at_job(source_type, source_id, now)
    if direction == BACK:
        legs = last_legs(ids, now)
        ids = {pk for pk in ids if is_outside(legs.get(pk))}
    people = User.objects.filter(pk__in=ids, status='active', is_terminated=False).order_by('full_name', 'id')
    return [person for person in people if ot._ot_eligible(person)]


def origin_of(lead, now=None):
    """Nơi người phụ trách đang ở (điểm xuất phát của chặng đi kế tiếp): tên công trình hoặc Công ty."""
    if lead is None:
        return OFFICE
    now = now or timezone.now()
    pk = ot._person_id(lead)
    leg = last_legs([pk], now).get(pk)
    person = User.objects.filter(pk=pk).first()
    worked = _worked_after([(pk, person, leg, now, None)]).get(pk)
    if worked:
        return _site_names({worked}).get(worked) or (place_of(leg.session) if is_outside(leg) else OFFICE)
    return place_of(leg.session) if is_outside(leg) else OFFICE


def default_members(source_type, source_id, direction, lead, *, project_task=None, people=None, now=None):
    """Chọn sẵn. Đi: người phụ trách đang ở công trình khác = cả nhóm đang ở đó (đi tiếp); không thì người ngày đầu
    có lịch từ hôm nay (không có thì ngày đầu). Về: người đang ở công trình của việc này (không có thì mọi người đang
    ở ngoài trong danh sách). Luôn gồm người phụ trách nếu hợp lệ; chỉ trong danh sách ứng viên."""
    now = now or timezone.now()
    if people is None:
        people = candidates(source_type, source_id, lead, project_task=project_task, direction=direction, now=now)
    allowed = {p.id for p in people}
    lead_id = ot._person_id(lead) if lead is not None else None
    picked = set()
    if direction == BACK:
        picked = (_people_at_job(source_type, source_id, now) & allowed) or set(allowed)
    else:
        lead_leg = last_legs([lead_id], now).get(lead_id) if lead_id else None
        if is_outside(lead_leg) and _job_of(lead_leg) != (source_type, source_id):
            picked = _people_at_job(*_job_of(lead_leg), now) & allowed
        if not picked:
            days = _grid_days(source_type, source_id, project_task)
            if days:
                today = timezone.localtime(now).date()
                upcoming = [day for day in days if day >= today]
                picked = set(days[min(upcoming)] if upcoming else days[min(days)])
    if lead_id is not None:
        picked.add(lead_id)
    return [pk for pk in sorted(picked) if pk in allowed]


# ---------------------------------------------------------------- lập / sửa phiếu

def _reusable_planned(actor, source_type, source_id, source, now):
    """Phiếu lập trước cùng việc + cùng chiều của người phụ trách, giờ dự kiến quanh lúc bấm đi ngay."""
    window = timedelta(hours=REUSE_HOURS)
    return trips(source_type, source_id).filter(
        ot_source=source, status=OvertimeSession.STATUS_PLANNED, lead_id__in=task_subject_ids(actor),
    ).exclude(approval=OvertimeSession.APPROVAL_REJECTED).filter(
        Q(work_date=timezone.localtime(now).date())
        | Q(planned_start__gte=now - window, planned_start__lte=now + window)
    ).order_by('planned_start', 'id').first()


def _names(ids):
    return ', '.join(sorted((u.full_name or u.username) for u in User.objects.filter(pk__in=ids)))


def _check_members(source, picked, allowed, source_type, source_id, now):
    outside = [pk for pk in picked if pk not in allowed]
    if outside:
        if source == BACK:
            raise ot.OvertimeError(
                f'Chặng về chỉ ghi cho người đang ở ngoài (đã có chặng đi, chưa về): {_names(outside)}.'
            )
        raise ot.OvertimeError('Có người không có tên trên lưới phân công của việc hoặc không được tính OT.')
    if source == OUT:
        legs = last_legs(picked, now)
        dup = [pk for pk, leg in legs.items() if at_job(leg, source_type, source_id)
               and leg.session.status in (OvertimeSession.STATUS_PLANNED, OvertimeSession.STATUS_OPEN)]
        if dup:
            raise ot.OvertimeError(f'Đã có chặng đi tới việc này chưa xong: {_names(dup)}.')


def create_trip(actor, *, source_type, source_id, direction, member_ids, planned_start=None, planned_end=None,
                note='', project_task_id=None, start_now=False, photo=None, channel=OvertimeSession.CHANNEL_WEB,
                now=None):
    """Lập phiếu di chuyển (một chặng). start_now (người phụ trách, kèm ảnh) = bắt đầu ngay; không thì cần giờ khởi
    hành dự kiến. Trả phiếu (đã bắt đầu nếu start_now)."""
    from app.services.overtime_settings import get_ot_settings, lead_allowed

    now = now or timezone.now()
    if not get_ot_settings().enabled:
        raise ot.OvertimeError('Ghi nhận OT chưa bật (Nhân sự → Cài đặt OT).')
    source = direction_of(direction)
    ptask = _project_task(source_type, source_id, project_task_id)
    allow_done = source == BACK
    own = lead_task(actor, source_type, source_id, allow_done=allow_done, now=now)
    manager = can_plan(actor, source_type, source_id)
    if own is not None and not lead_allowed(actor) and not (manager and not start_now):
        raise ot.OvertimeError('Bạn chưa thuộc danh sách người phụ trách được ghi OT (Cài đặt OT).')
    if own is None and not manager:
        if source == OUT and lead_task(actor, source_type, source_id, allow_done=True, now=now) is not None:
            raise ot.OvertimeError('Việc đã hoàn thành — chỉ ghi được chặng Về công ty (trong ngày hoàn thành).')
        raise ot.OvertimeError('Chỉ người phụ trách việc hoặc quản lý mới lập phiếu di chuyển.')
    if start_now and own is None:
        raise ot.OvertimeError('Chỉ người phụ trách đang đi mới bắt đầu di chuyển (gửi ảnh lúc khởi hành).')
    if start_now and photo is None:
        raise ot.OvertimeError('Chụp ảnh lúc khởi hành để bắt đầu di chuyển.')
    if start_now:
        planned = _reusable_planned(actor, source_type, source_id, source, now)
        if planned is not None:
            # Đã có phiếu lập trước cùng chiều: bắt đầu đúng phiếu đó, không tạo phiếu trùng
            if member_ids:
                set_members(actor, planned.id, member_ids, now=now)
            return ot._start_ticket(actor, planned.id, photo=photo, channel=channel, now=now)
    lead = own.assignee if own is not None else source_lead(source_type, source_id, allow_done=allow_done, now=now)
    if lead is None:
        raise ot.OvertimeError('Việc chưa có người phụ trách đang mở.' if source == OUT else
                               'Việc không có người phụ trách đang mở hoặc vừa hoàn thành hôm nay.')
    if not start_now:
        if planned_start is None:
            raise ot.OvertimeError('Chọn giờ khởi hành dự kiến.')
        if planned_end is not None and planned_end <= planned_start:
            raise ot.OvertimeError('Giờ đến dự kiến phải sau giờ khởi hành.')
    people = candidates(source_type, source_id, lead, project_task=ptask, direction=source, now=now)
    allowed = {p.id for p in people}
    picked = [int(pk) for pk in dict.fromkeys(member_ids or [])] or \
        default_members(source_type, source_id, source, lead, project_task=ptask, people=people, now=now)
    if not picked:
        raise ot.OvertimeError('Chọn ít nhất một người đi.' if source == OUT else
                               'Không ai đang ở ngoài — chặng về chỉ ghi cho người đã có chặng đi.')
    _check_members(source, picked, allowed, source_type, source_id, now)
    work_date = timezone.localtime(now if start_now else planned_start).date()
    ot._check_planned_overlap(picked, work_date, None if start_now else planned_start, planned_end)
    # Người duyệt lập trước = đã duyệt; người phụ trách tự lập / tự đi = duyệt sau
    approval = OvertimeSession.APPROVAL_PRE if manager and not start_now else OvertimeSession.APPROVAL_POST
    with transaction.atomic():
        ticket = OvertimeSession.objects.create(
            source_type=source_type, source_id=source_id, staff_task=own or StaffTask.objects.filter(
                source_type=source_type, source_id=source_id, assignee_id__in=task_subject_ids(lead),
            ).order_by('-id').first(),
            project_task=ptask, lead=lead, work_date=work_date, status=OvertimeSession.STATUS_PLANNED,
            ot_source=source, approval=approval, channel=channel,
            planned_start=None if start_now else planned_start, planned_end=planned_end,
            reason=(note or '').strip()[:500], last_activity_at=now,
        )
        for pk in picked:
            OvertimeSessionMember.objects.create(session=ticket, user_id=pk)
        ot._event(ticket, OvertimeSessionEvent.KIND_PLAN, actor=actor, at=now, members=picked, source=source,
                  planned_start=timezone.localtime(planned_start).isoformat() if planned_start and not start_now else None)
        if start_now:
            ticket = ot._start_ticket(actor, ticket.id, photo=photo, channel=channel, now=now)
    return ticket


def set_members(actor, ticket_id, member_ids, now=None):
    """Sửa người đi của phiếu Chưa bắt đầu (người phụ trách hoặc người lập / quản lý)."""
    now = now or timezone.now()
    with transaction.atomic():
        ticket = OvertimeSession.objects.select_for_update().filter(pk=ticket_id, ot_source__in=ot.TRAVEL_SOURCES).first()
        if ticket is None:
            raise ot.OvertimeError('Không tìm thấy phiếu di chuyển.')
        if ticket.status != OvertimeSession.STATUS_PLANNED:
            raise ot.OvertimeError('Phiếu đã bắt đầu — không đổi người được nữa.')
        if not (ticket.lead_id in task_subject_ids(actor) or can_plan(actor, ticket.source_type, ticket.source_id)):
            raise ot.OvertimeError('Không có quyền sửa phiếu di chuyển này.')
        have = set(ticket.members.values_list('user_id', flat=True))
        # Người đã có trong phiếu luôn giữ được (chặng cuối của họ chính là phiếu này)
        allowed = {p.id for p in candidates(ticket.source_type, ticket.source_id, ticket.lead,
                                            project_task=ticket.project_task, direction=ticket.ot_source,
                                            now=now)} | have
        picked = [int(pk) for pk in dict.fromkeys(member_ids or [])]
        if not picked:
            raise ot.OvertimeError('Chọn ít nhất một người đi.')
        new = [pk for pk in picked if pk not in have]
        _check_members(ticket.ot_source, new, allowed, ticket.source_type, ticket.source_id, now)
        ticket.members.exclude(user_id__in=picked).delete()
        for pk in new:
            OvertimeSessionMember.objects.create(session=ticket, user_id=pk)
        ot._event(ticket, OvertimeSessionEvent.KIND_REPLAN, actor=actor, members=picked)
    return ticket


def panel_state(user, source_type, source_id, now=None):
    """Khối «Di chuyển» của chi tiết việc (web): ai lập / đi được, chiều nào được, người chọn sẵn mỗi chiều."""
    from app.services.overtime_settings import lead_allowed

    now = now or timezone.now()
    own = lead_task(user, source_type, source_id, allow_done=True, now=now)
    is_lead = own is not None and lead_allowed(user)
    manager = can_plan(user, source_type, source_id)
    out = {'can_start': is_lead, 'can_plan': manager, 'can_go': False, 'has_outbound': False, 'candidates': [],
           'candidates_back': [], 'defaults': {}, 'origin': OFFICE}
    if not (is_lead or manager):
        return out
    lead = own.assignee if own is not None else source_lead(source_type, source_id, allow_done=True, now=now)
    if lead is None:
        return out
    open_now = own.status in StaffTask.OPEN_STATUSES if own is not None else \
        source_lead(source_type, source_id, now=now) is not None
    people = {
        OUT: candidates(source_type, source_id, lead, direction=OUT, now=now) if open_now else [],
        BACK: candidates(source_type, source_id, lead, direction=BACK, now=now),
    }
    serial = lambda rows: [{'id': p.id, 'name': (p.full_name or p.username or '').strip()} for p in rows]  # noqa: E731
    out.update({
        'can_go': open_now,
        'has_outbound': bool(people[BACK]),
        'candidates': serial(people[OUT]),
        'candidates_back': serial(people[BACK]),
        'origin': origin_of(lead, now),
        'defaults': {
            key: default_members(source_type, source_id, direction, lead, people=people[direction], now=now)
            for key, direction in (('out', OUT), ('back', BACK))
        },
    })
    return out


def _name(user):
    return (user.full_name or user.username or '').strip()


def _job_open(source_type, source_id):
    return StaffTask.objects.filter(source_type=source_type, source_id=source_id,
                                    status__in=StaffTask.OPEN_STATUSES).exists()


def trip_fields(session, members=None, now=None):
    """Phần riêng của phiếu di chuyển cho giao diện (chi tiết việc, Duyệt OT):
    - travel_route: chặng «A → B» (theo người phụ trách nếu có trong phiếu; người khác chặng khác thì nối «; »);
    - no_return: tên người đã đến công trình của chặng đi này, việc đã xong mà chưa ghi chặng về (vẫn đang ở đó).
    Phiếu không phải di chuyển → {}."""
    if session.ot_source not in ot.TRAVEL_SOURCES:
        return {}
    members = list(members) if members is not None else list(session.members.select_related('user'))
    for member in members:
        member.session = session
    routes = routes_for(members)
    lead_ids = task_subject_ids(session.lead) if session.lead_id else set()
    ordered = sorted(members, key=lambda m: (m.user_id not in lead_ids, m.id))
    texts = list(dict.fromkeys(route_text(routes[m.id]) for m in ordered if m.id in routes))
    no_return = []
    arrived = session.status in (OvertimeSession.STATUS_CLOSED, OvertimeSession.STATUS_AUTO_CLOSED) or (
        session.status == OvertimeSession.STATUS_CANCELLED and session.cancel_reason == ot.TRAVEL_NONE_REASON)
    if session.ot_source == OUT and arrived and not _job_open(session.source_type, session.source_id):
        legs = last_legs([m.user_id for m in members], now)
        no_return = [_name(m.user) for m in ordered if legs.get(m.user_id) is not None
                     and legs[m.user_id].id == m.id]
    return {'travel_route': '; '.join(texts), 'no_return': no_return}


# ---------------------------------------------------------------- sửa chặng chọn nhầm (trang Duyệt OT)

LEG_WINDOW_DAYS = 7     # việc chọn được khi sửa chặng: thời gian việc cách ngày của phiếu ≤ 7 ngày (hoặc đang mở)
LEG_JOBS_LIMIT = 30


def _job_label(task):
    return ot.source_label(task)


def _leg_text(session, members=None):
    """«Di chuyển đi · Bảo trì — CT A · Công ty → CT A» — ghi vào nhật ký trước / sau khi sửa chặng."""
    route = trip_fields(session, members).get('travel_route') or ''
    parts = [session.get_ot_source_display(), ot.source_label(session), route]
    return ' · '.join(part for part in parts if part)


def _site_key(task):
    return ' '.join(((task.site_name or task.title or '') or '').lower().split())


def leg_jobs(session):
    """Việc chọn được khi sửa chặng của phiếu di chuyển (người dùng chốt 2026-12-10 — danh sách cũ quá dài, trùng).

    Mỗi công trình MỘT dòng (cùng loại việc + cùng tên công trình gộp lại: bảo trì nhiều hệ thống, nhiều người trong
    phiếu cùng phụ trách…). Nguồn: việc mà người phụ trách hoặc người trong phiếu phụ trách / được giao, đang mở hoặc có
    thời gian cách ngày của phiếu ≤ LEG_WINDOW_DAYS ngày. Mỗi dòng có cờ gợi ý theo lịch trình liền kề:
    - `suggest_out` (Đi tới): công trình KẾ TIẾP trên lưới phân công của người đi — ngày có lịch sớm nhất từ ngày của
      phiếu, không phải nơi đang đứng (xuất phát của chặng), chưa xong trước giờ khởi hành. Công ty → A chỉ thấy A,
      ở A → chỉ thấy B…
    - `suggest_back` (Về công ty): công trình đang đứng (xuất phát của chặng).
    Giao diện mặc định chỉ hiện việc gợi ý + việc đang chọn, «Hiện mọi công trình» khi lịch trình đã đổi. Việc hiện tại
    luôn có, đứng đầu."""
    members = list(session.members.select_related('user', 'session', 'session__staff_task'))
    people = [session.lead, *[m.user for m in members]]
    subjects = set()
    for person in people:
        if person is not None:
            subjects |= task_subject_ids(person)
    day = session.work_date
    tz = timezone.get_current_timezone()
    lo = timezone.make_aware(datetime.combine(day - timedelta(days=LEG_WINDOW_DAYS), time.min), tz)
    hi = timezone.make_aware(datetime.combine(day + timedelta(days=LEG_WINDOW_DAYS + 1), time.min), tz)
    near = (Q(start_at__lt=hi) & (Q(due_at__gte=lo) | Q(completed_at__gte=lo))) | Q(completed_at__gte=lo, completed_at__lt=hi)
    rows = list(StaffTask.objects.filter(assignee_id__in=subjects).filter(
        near | Q(status__in=StaffTask.OPEN_STATUSES),
    ).exclude(status=StaffTask.STATUS_CANCELLED).select_related('assignee').order_by('-id')[:500])
    current = (session.source_type, session.source_id)
    if session.staff_task is not None and not any((t.source_type, t.source_id) == current for t in rows):
        rows.insert(0, session.staff_task)

    # Nơi đang đứng khi khởi hành (xuất phát của chặng) và giờ khởi hành
    origins = set()
    if members:
        for origin, _target in routes_for(members).values():
            if origin and origin != OFFICE:
                origins.add(' '.join(origin.lower().split()))
    depart = min((_leg_time(m) for m in members), default=None) or session.started_at or session.planned_start
    # Ngày có lịch của người đi trên lưới (từ ngày của phiếu)
    grid = _grid_jobs(subjects, day, day + timedelta(days=LEG_WINDOW_DAYS))
    plan_days = {}
    for jobs in grid.values():
        for key, days in jobs.items():
            plan_days.setdefault(key, set()).update(days)

    def distance(task):
        start = ot._local(task.start_at).date() if task.start_at else None
        end = ot._local(task.completed_at or task.due_at).date() if (task.completed_at or task.due_at) else None
        if start and end and start <= day <= end:
            return 0
        anchor = [d for d in (start, end) if d]
        return min(abs((d - day).days) for d in anchor) if anchor else 999

    groups = {}
    for task in rows:
        gkey = (task.source_type, _site_key(task) or f'#{task.source_id}')
        groups.setdefault(gkey, []).append(task)

    open_statuses = set(StaffTask.OPEN_STATUSES)
    items = []
    for (kind, site), tasks in groups.items():
        keys = {(t.source_type, t.source_id) for t in tasks}
        is_current = current in keys

        def pick(task):
            return ((task.source_type, task.source_id) != current, task.status not in open_statuses,
                    task.assignee_id not in subjects, -task.id)

        rep = min(tasks, key=pick)
        days = set().union(*(plan_days.get(key, set()) for key in keys))
        next_day = min(days) if days else None
        done_before = depart is not None and all(
            t.status not in open_statuses and t.completed_at and t.completed_at <= depart for t in tasks)
        items.append({
            'rep': rep, 'site': site, 'current': is_current, 'next_day': next_day,
            'here': site in origins, 'done_before': done_before,
            'count': len(keys), 'distance': min(distance(t) for t in tasks),
        })

    upcoming = [it for it in items if it['next_day'] and not it['here'] and not it['done_before']]
    first_day = min((it['next_day'] for it in upcoming), default=None)
    for it in items:
        it['suggest_out'] = bool(first_day and it in upcoming and it['next_day'] == first_day)
        it['suggest_back'] = it['here']

    items.sort(key=lambda it: (not it['current'], not (it['suggest_out'] or it['suggest_back']),
                               it['next_day'] or DATE_MAX, it['distance'], -it['rep'].id))
    out = []
    for it in items[:LEG_JOBS_LIMIT]:
        task = it['rep']
        out.append({
            'key': f'{task.source_type}:{task.source_id}',
            'source_type': task.source_type,
            'source_id': task.source_id,
            'label': _job_label(task),
            'status_label': task.get_status_display(),
            'lead_name': _name(task.assignee) if task.assignee_id else '',
            'current': it['current'],
            'count': it['count'],
            'plan_day': it['next_day'].isoformat() if it['next_day'] else None,
            'suggest_out': it['suggest_out'],
            'suggest_back': it['suggest_back'],
        })
    return out


def _job_task(session, source_type, source_id):
    """StaffTask gắn phiếu khi đổi sang việc khác: của chính người phụ trách phiếu (nếu họ cũng phụ trách việc đó),
    không thì người phụ trách của việc (đang mở trước, rồi mới nhất)."""
    qs = StaffTask.objects.filter(source_type=source_type, source_id=source_id).exclude(
        status=StaffTask.STATUS_CANCELLED).select_related('assignee')
    if session.lead_id:
        own = qs.filter(assignee_id__in=task_subject_ids(session.lead))
        task = own.filter(status__in=StaffTask.OPEN_STATUSES).order_by('-id').first() or own.order_by('-id').first()
        if task is not None:
            return task
    return qs.filter(status__in=StaffTask.OPEN_STATUSES).order_by('-id').first() or qs.order_by('-id').first()


def fix_leg(actor, session_id, *, direction, source_type, source_id, reason, now=None):
    """Sửa chặng chọn nhầm (người dùng yêu cầu 2026-12-10): người duyệt OT đổi chiều (Đi tới ↔ Về công ty) và / hoặc
    việc (công trình đến) của một phiếu di chuyển. Không đổi giờ, người, trạng thái duyệt — giờ di chuyển không phụ
    thuộc chiều / công trình (hệ số 1). Điểm xuất phát «A → …» vẫn suy từ chặng liền trước của từng người (routes_for)
    nên chặng sau tự đổi theo; xuất phát sai thì sửa chặng trước. Lý do bắt buộc, ghi nhật ký trước → sau."""
    now = now or timezone.now()
    if not ot.can_review(actor):
        raise ot.OvertimeError('Cần quyền Duyệt OT để sửa chặng.')
    reason = (reason or '').strip()
    if not reason:
        raise ot.OvertimeError('Nhập lý do sửa chặng.')
    new_source = direction_of(direction)
    source_type = (source_type or '').strip()
    try:
        source_id = int(source_id)
    except (TypeError, ValueError):
        raise ot.OvertimeError('Chọn việc của chặng.') from None
    if source_type not in dict(StaffTask.SOURCE_CHOICES):
        raise ot.OvertimeError('Loại việc không hợp lệ.')
    with transaction.atomic():
        session = OvertimeSession.objects.select_for_update().select_related(
            'lead', 'staff_task', 'project_task').filter(pk=session_id, ot_source__in=ot.TRAVEL_SOURCES).first()
        if session is None:
            raise ot.OvertimeError('Không tìm thấy phiếu di chuyển.')
        if session.status == OvertimeSession.STATUS_CANCELLED:
            raise ot.OvertimeError('Phiếu đã hủy — không sửa chặng được.')
        ot.ensure_month_open(session)
        same_job = (source_type, source_id) == (session.source_type, session.source_id)
        if same_job and new_source == session.ot_source:
            raise ot.OvertimeError('Chặng không đổi — chọn chiều hoặc việc khác.')
        task = session.staff_task if same_job else _job_task(session, source_type, source_id)
        if task is None:
            raise ot.OvertimeError('Không tìm thấy việc này trên Bảng công việc.')
        members = list(session.members.select_related('user'))
        before = {'direction': session.ot_source, 'text': _leg_text(session, members)}
        session.ot_source = new_source
        fields = ['ot_source', 'updated_at']
        if not same_job:
            session.source_type, session.source_id, session.staff_task = source_type, source_id, task
            session.project_task = None
            fields += ['source_type', 'source_id', 'staff_task', 'project_task']
            if task.assignee_id and session.lead_id not in task_subject_ids(task.assignee):
                session.lead = task.assignee
                fields.append('lead')
        session.save(update_fields=fields)
        after = {'direction': session.ot_source, 'text': _leg_text(session, members)}
        ot._event(session, OvertimeSessionEvent.KIND_REPLAN, actor=actor, at=now, leg=True,
                  before=before, after=after, reason=reason[:500])
    return session


def next_options(user, source_type, source_id, now=None):
    """Sau khi Xác nhận hoàn thành (web): đội còn ở công trình của việc này → gợi ý Về công ty / Đi tiếp việc khác.
    Chỉ cho người phụ trách việc (đang mở hoặc vừa xong hôm nay) thuộc danh sách được ghi OT."""
    from app.services.overtime_settings import get_ot_settings, lead_allowed

    empty = {'here': [], 'can_back': False, 'next_jobs': []}
    now = now or timezone.now()
    if not get_ot_settings().enabled or not lead_allowed(user):
        return empty
    if lead_task(user, source_type, source_id, allow_done=True, now=now) is None:
        return empty
    here = _people_at_job(source_type, source_id, now)
    if not here:
        return empty
    jobs = [task for task in open_jobs(user, now=now, exclude=(source_type, source_id))
            if task.status in StaffTask.OPEN_STATUSES]
    return {
        'here': sorted(_name(p) for p in User.objects.filter(pk__in=here)),
        'can_back': True,
        'next_jobs': [{'source_type': t.source_type, 'source_id': t.source_id, 'label': ot.source_label(t)}
                      for t in jobs],
    }


def due_reminders(now=None, *, last_call=False):
    """Phiếu di chuyển Chưa bắt đầu sắp tới giờ khởi hành: lần 1 trước remind_planned_minutes (Cài đặt OT),
    lần 2 trước 10 phút. Cửa sổ tới 2 giờ sau giờ dự kiến."""
    from app.services import ot_policy
    from app.services.ot_plan import LAST_CALL_MINUTES

    now = now or timezone.now()
    tickets = OvertimeSession.objects.filter(
        ot_source__in=ot.TRAVEL_SOURCES, status=OvertimeSession.STATUS_PLANNED, planned_start__isnull=False,
        planned_start__gt=now - timedelta(hours=2), planned_start__lte=now + timedelta(hours=6),
    ).exclude(approval=OvertimeSession.APPROVAL_REJECTED).select_related('lead', 'staff_task', 'project_task')
    out = []
    for ticket in tickets:
        minutes = LAST_CALL_MINUTES if last_call else ot_policy.policy_for(ticket.work_date).remind_planned_minutes
        mark = ticket.planned_start - timedelta(minutes=minutes)
        if mark > now or (ticket.created_at and ticket.created_at >= mark):
            continue
        if not last_call and minutes > LAST_CALL_MINUTES and ticket.planned_start - timedelta(minutes=LAST_CALL_MINUTES) <= now:
            continue
        out.append(ticket)
    return out


def open_jobs(user, limit=8, now=None, *, exclude=None):
    """Việc người này phụ trách cho lệnh /dichuyen: đang mở (gần hôm nay trước), rồi việc đã xong hôm nay (chỉ để
    ghi chặng về). exclude = (source_type, source_id) bỏ khỏi danh sách (đi tiếp sang việc khác)."""
    now = now or timezone.now()
    today = timezone.localtime(now).date()
    subjects = task_subject_ids(user)
    tasks = list(StaffTask.objects.filter(assignee_id__in=subjects, status__in=StaffTask.OPEN_STATUSES)
                 .order_by('-id')[:60])

    def distance(task):
        start = ot._local(task.start_at).date() if task.start_at else None
        due = ot._local(task.due_at).date() if task.due_at else None
        if start and due and start <= today <= due:
            return 0
        anchor = start or due
        return abs((anchor - today).days) if anchor else 999

    done = [task for task in StaffTask.objects.filter(
        assignee_id__in=subjects, status=StaffTask.STATUS_DONE,
        completed_at__gte=now - timedelta(days=1),
    ).order_by('-completed_at')[:20] if done_today(task, now)]
    seen, out = {exclude} if exclude else set(), []
    for task in [*sorted(tasks, key=distance), *done]:
        key = (task.source_type, task.source_id)
        if key in seen:
            continue
        seen.add(key)
        out.append(task)
        if len(out) >= limit:
            break
    return out


__all__ = [
    'BACK', 'DIRECTION_LABELS', 'DIRECTION_TARGET', 'OFFICE', 'OUT', 'at_job', 'can_plan', 'candidates',
    'create_trip', 'default_members', 'direction_of', 'done_today', 'due_reminders', 'is_outside', 'last_legs',
    'lead_task', 'next_options', 'open_jobs', 'origin_of', 'panel_state', 'place_of', 'route_text', 'routes_for',
    'fix_leg', 'leg_jobs', 'set_members', 'trip_fields',
    'source_lead', 'trips', 'usable_task',
]
