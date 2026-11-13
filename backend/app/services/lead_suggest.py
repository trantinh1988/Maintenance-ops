"""Gợi ý người phụ trách cho sự cố / sửa chữa chưa giao — thanh gợi ý trên trang Sự cố, Sửa chữa (2026-11-13).

Chỉ đọc, không tự giao: người dùng bấm «Giao cho …» thì mở form phân công có sẵn với người phụ trách điền sẵn.

1. Chọn phiếu: phiếu đang mở chưa có người (cùng luật `?attention=unassigned` của incidents_repairs_kpi),
   ưu tiên sự cố mức Khẩn cấp → Cao → … rồi báo sớm nhất; sửa chữa có hẹn trả sớm nhất → nhận sớm nhất.
2. Ứng viên = hồ sơ kỹ thuật đang làm (`assignment_staff`: phòng Kỹ thuật / Đội ngoài). Nghỉ cả ngày hôm nay
   (bảng công phép / nghỉ bù) thì loại. **Đội ngoài** (người dùng chốt 2026-11-13): không giao sửa chữa; sự cố chỉ
   gợi ý khi người đó đã từng làm ở công trình này (sự cố hoặc bảo trì trong 365 ngày).
3. Điểm (cao → thấp):
   - hôm nay: trống +3 · có việc nửa ngày / chỉ phụ trách +1,5 · kín ngày 0 · nghỉ nửa buổi −1. Lịch hôm nay lấy
     từ `work_schedule_board.build_board` — cùng nguồn Lịch công tác / «Đội kỹ thuật hôm nay» (lưới theo ngày,
     người phụ trách không có tên trên lưới, phiếu cũ chưa có lưới = có mặt cả khoảng; sửa 2026-11-13: trước đó
     chỉ đọc lưới theo ngày nên người phụ trách / hạng mục chưa có lưới bị coi là «còn trống»).
   - quen việc trong 365 ngày: cùng công trình + cùng hệ thống ×2 / lần, cùng công trình khác hệ thống ×1 / lần
     (phụ trách hoặc có tên trên lưới), bảo trì cùng công trình ×0,5 / việc (tối đa 4)
   - đang phụ trách sự cố / sửa chữa mở: −0,5 / phiếu (tối đa −3)
   Bằng điểm → ít việc mở hơn → tên.
"""
from __future__ import annotations

from collections import Counter, defaultdict
from datetime import timedelta

from django.db.models import Case, IntegerField, Value, When
from django.utils import timezone

PRIORITY_ORDER = {'urgent': 0, 'high': 1, 'medium': 2, 'low': 3}
HISTORY_DAYS = 365
MAX_CANDIDATES = 3
FULL_LEAVE = ('LEAVE', 'COMP')
HALF_LEAVE = ('MORNING', 'AFTERNOON', 'COMP_MORNING', 'COMP_AFTERNOON')
KIND_MODULE = {'incident': 'incidents', 'repair': 'repairs'}


def _norm(text):
    return ' '.join(str(text or '').split()).casefold()


def pick_incident(ticket_id=None):
    from app.models import Incident
    from app.services.incidents_repairs_kpi import incident_unassigned_q

    qs = Incident.objects.filter(incident_unassigned_q()).select_related('building', 'system_type')
    if ticket_id:
        return qs.filter(pk=ticket_id).first(), qs.count()
    ordered = qs.annotate(_p=Case(
        *[When(priority=key, then=Value(rank)) for key, rank in PRIORITY_ORDER.items()],
        default=Value(len(PRIORITY_ORDER)), output_field=IntegerField(),
    )).order_by('_p', 'reported_at', 'id')
    return ordered.first(), qs.count()


def pick_repair(ticket_id=None):
    from app.models import Repair
    from app.services.incidents_repairs_kpi import _unassigned_repair_ids

    ids = _unassigned_repair_ids(Repair.objects.all())
    qs = Repair.objects.filter(pk__in=ids)
    if ticket_id:
        return qs.filter(pk=ticket_id).first(), len(ids)
    rows = sorted(qs, key=lambda r: (
        r.expected_return_date is None, r.expected_return_date or r.receive_date, r.receive_date, r.id,
    ))
    return (rows[0] if rows else None), len(ids)


def _today_schedule(today):
    """({user_id: 'free' | 'half' | 'lead' | 'busy'}, {user_id: mã ô bảng công nghỉ}) hôm nay của cả Kỹ thuật và
    Đội ngoài, đọc từ Lịch công tác (build_board) — không tự tính lại."""
    from app.services.work_schedule_board import TEAM_EXTERNAL, TEAM_TECH, build_board

    iso = today.isoformat()
    load, leave = {}, {}
    for team in (TEAM_TECH, TEAM_EXTERNAL):
        board = build_board(date_from=today, date_to=today, team=team)
        for person in board.get('people') or []:
            cell = (person.get('cells') or {}).get(iso)
            if not cell:
                continue
            if cell.get('leave_type'):
                leave[person['user_id']] = cell['leave_type']
            if not cell.get('jobs'):
                continue
            if cell.get('lead_only'):
                load[person['user_id']] = 'lead'
            elif cell.get('shift') in ('am', 'pm'):
                load[person['user_id']] = 'half'
            else:
                load[person['user_id']] = 'busy'
    return load, leave


def _open_leads(user_ids):
    from app.models import Incident, Repair
    from app.services.incidents_repairs_kpi import incident_open_q, repair_open_q

    counts = Counter(Incident.objects.filter(incident_open_q(), leader_id__in=user_ids).values_list('leader_id', flat=True))
    counts.update(Repair.objects.filter(repair_open_q(), leader_id__in=user_ids).values_list('leader_id', flat=True))
    return counts


def _incident_history(incident, user_ids, since):
    """{user_id: {'same_system': n, 'same_site': n}} — sự cố cũ cùng công trình (phụ trách hoặc trên lưới)."""
    from app.models import Incident, PersonnelTaskDailyStaffing

    past = Incident.objects.filter(building_id=incident.building_id, reported_at__gte=since).exclude(pk=incident.pk)
    system_of = dict(past.values_list('id', 'system_type_id'))
    people = defaultdict(set)
    for inc_id, leader_id in past.filter(leader_id__in=user_ids).values_list('id', 'leader_id'):
        people[leader_id].add(inc_id)
    for inc_id, uid in PersonnelTaskDailyStaffing.objects.filter(
        user_id__in=user_ids, personnel_task__incident_id__in=list(system_of),
    ).values_list('personnel_task__incident_id', 'user_id').distinct():
        people[uid].add(inc_id)
    out = {}
    for uid, ids in people.items():
        same = sum(1 for i in ids if system_of.get(i) == incident.system_type_id)
        out[uid] = {'same_system': same, 'same_site': len(ids) - same}
    return out


def _repair_history(repair, user_ids, since):
    from app.models import Repair, RepairDailyStaffing

    name = _norm(repair.building_name)
    if not name:
        return {}
    past = Repair.objects.filter(receive_date__gte=since, building_name__iexact=repair.building_name.strip()) \
        .exclude(pk=repair.pk)
    system_of = {pk: _norm(sys) for pk, sys in past.values_list('id', 'system_type_name')}
    people = defaultdict(set)
    for pk, leader_id in past.filter(leader_id__in=user_ids).values_list('id', 'leader_id'):
        people[leader_id].add(pk)
    for pk, uid in RepairDailyStaffing.objects.filter(
        user_id__in=user_ids, repair_id__in=list(system_of),
    ).values_list('repair_id', 'user_id').distinct():
        people[uid].add(pk)
    target = _norm(repair.system_type_name)
    out = {}
    for uid, ids in people.items():
        same = sum(1 for i in ids if target and system_of.get(i) == target)
        out[uid] = {'same_system': same, 'same_site': len(ids) - same}
    return out


def _maintenance_at(building_ids, user_ids, since):
    """{user_id: số việc bảo trì Điều phối ở các công trình này} (phụ trách hoặc trên lưới)."""
    from app.models import PersonnelTask, PersonnelTaskDailyStaffing

    if not building_ids:
        return {}
    tasks = PersonnelTask.objects.filter(
        work_type='maintenance', building_id__in=building_ids, execution_date__gte=since,
    )
    people = defaultdict(set)
    for pk, leader_id in tasks.filter(leader_id__in=user_ids).values_list('id', 'leader_id'):
        people[leader_id].add(pk)
    for pk, uid in PersonnelTaskDailyStaffing.objects.filter(
        user_id__in=user_ids, personnel_task__in=tasks,
    ).values_list('personnel_task_id', 'user_id').distinct():
        people[uid].add(pk)
    return {uid: len(ids) for uid, ids in people.items()}


LOAD_TEXT = {
    'free': 'hôm nay còn trống',
    'half': 'hôm nay có việc nửa ngày',
    'lead': 'hôm nay đang phụ trách việc khác',
    'busy': 'hôm nay đã có việc cả ngày',
}
LOAD_SCORE = {'free': 3.0, 'half': 1.5, 'lead': 1.5, 'busy': 0.0}


def rank_candidates(kind, ticket, *, today=None, limit=MAX_CANDIDATES):
    from app.models import Building
    from app.services.staff_task_service import assignment_staff

    today = today or timezone.localdate()
    # assignment_staff = chỉ hồ sơ nhân viên (services/people) — tài khoản đăng nhập từng bị gợi ý như người «còn trống»
    staff = assignment_staff()
    ids = [u.id for u in staff]
    if not ids:
        return []
    since = timezone.now() - timedelta(days=HISTORY_DAYS)
    busy_today, leave = _today_schedule(today)
    load = {uid: busy_today.get(uid, 'free') for uid in ids}
    open_counts = _open_leads(ids)
    if kind == 'incident':
        history = _incident_history(ticket, ids, since)
        building_ids = [ticket.building_id]
        noun = 'sự cố'
    else:
        history = _repair_history(ticket, ids, since)
        name = (ticket.building_name or '').strip()
        building_ids = list(Building.objects.filter(name__iexact=name).values_list('id', flat=True)) if name else []
        noun = 'phiếu sửa chữa'
    maint = _maintenance_at(building_ids, ids, since)

    from app.services.work_schedule_board import TEAM_EXTERNAL, team_of

    rows = []
    for user in staff:
        status = leave.get(user.id)
        if status in FULL_LEAVE:
            continue
        hist = history.get(user.id, {})
        same_system = hist.get('same_system', 0)
        same_site = hist.get('same_site', 0)
        maint_n = maint.get(user.id, 0)
        external = team_of(user) == TEAM_EXTERNAL
        if external and (kind == 'repair' or not (same_system + same_site + maint_n)):
            continue
        open_n = open_counts.get(user.id, 0)
        score = LOAD_SCORE[load[user.id]]
        reasons = [LOAD_TEXT[load[user.id]]]
        if status in HALF_LEAVE:
            score -= 1
            reasons.append('nghỉ bù nửa buổi' if status.startswith('COMP') else 'nghỉ phép nửa buổi')
        score += 2 * same_system + same_site + 0.5 * min(maint_n, 4)
        if same_system:
            reasons.append(f'đã xử lý {same_system} {noun} cùng hệ thống ở công trình này')
        if same_site:
            reasons.append(f'đã làm {same_site} {noun} khác ở công trình này')
        if maint_n:
            reasons.append(f'đã bảo trì công trình này {maint_n} lần')
        score -= min(0.5 * open_n, 3)
        if open_n:
            reasons.append(f'đang phụ trách {open_n} phiếu mở')
        rows.append({
            'user_id': user.id,
            'full_name': user.full_name or user.username,
            'department': user.department or '',
            'external': external,
            'today': load[user.id],
            'open_count': open_n,
            'familiar': same_system + same_site + maint_n,
            'score': round(score, 2),
            'reasons': reasons,
        })
    rows.sort(key=lambda r: (-r['score'], r['open_count'], r['full_name']))
    return rows[:limit]


def _ticket_payload(kind, ticket):
    if kind == 'incident':
        return {
            'id': ticket.id,
            'code': ticket.title,
            'site': getattr(ticket.building, 'name', '') or '',
            'system': getattr(ticket.system_type, 'name', '') or '',
            'priority': ticket.priority,
            'since': ticket.reported_at.isoformat() if ticket.reported_at else None,
        }
    first_line = (ticket.description or '').strip().splitlines()[0][:80] if ticket.description else ''
    return {
        'id': ticket.id,
        'code': first_line or f'Phiếu #{ticket.id}',
        'site': ticket.building_name or '',
        'system': ticket.system_type_name or ticket.equipment_name or '',
        'priority': None,
        'since': ticket.receive_date.isoformat() if ticket.receive_date else None,
    }


def suggest(kind, ticket_id=None):
    """{ticket, unassigned, candidates} — ticket None khi không còn phiếu chưa giao."""
    if kind not in KIND_MODULE:
        raise ValueError('kind phải là incident hoặc repair')
    ticket, total = (pick_incident if kind == 'incident' else pick_repair)(ticket_id)
    if ticket is None:
        return {'ticket': None, 'unassigned': total, 'candidates': []}
    return {
        'ticket': _ticket_payload(kind, ticket),
        'unassigned': total,
        'candidates': rank_candidates(kind, ticket),
    }
