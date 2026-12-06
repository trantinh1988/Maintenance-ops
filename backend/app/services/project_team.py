"""
Tab Nhân sự của một dự án — ai tham gia, vai trò gì, đã làm bao nhiêu ngày công, còn lịch tới đâu,
cập nhật gần nhất lúc nào. Định nghĩa ngày công / công việc dùng chung `project_overview`.

Ai có mặt trong danh sách:
- **Phụ trách dự án** (`Project.project_manager`) — luôn đầu danh sách.
- **Thành viên nhóm** (`ProjectAssignment`) — vai trò Chỉ huy trưởng / phó / Giám sát / Kỹ thuật.
- Người có tên trên **lưới Phân công** hoặc danh sách người thực hiện mà chưa vào nhóm → cờ
  `not_in_team` (người quản lý bấm «Thêm vào nhóm»).
Tài khoản đăng nhập và hồ sơ nhân viên đã liên kết là một người (gộp theo `staff_profile`).

Số liệu mỗi người:
- `done_days` / `upcoming_days`: ngày công trên lưới tính tới hôm nay / sau hôm nay.
- `share_percent`: phần của người đó trong tổng ngày công đã làm của dự án — làm tròn theo phần dư lớn
  nhất nên cộng mọi người đúng 100 (`_shares`). Người chưa có ngày công nào = 0.
- `tasks`: công việc có tên người đó (lưới hoặc người thực hiện), tình trạng theo `task_state`. Ngày công
  từng công việc chia lại khi một ngày làm nhiều công việc vượt 1 công (cả ngày việc A + cả ngày việc B
  = 0,5 + 0,5) — cộng các công việc = ngày công của người đó.
- `last_update_at`: lần gửi ảnh / ghi chú / đánh dấu đã làm / sửa công việc gần nhất.
"""
from __future__ import annotations

from collections import defaultdict
from datetime import date
from typing import Dict, List, Optional

from django.utils import timezone

from app.models import Project, ProjectAssignment, ProjectTaskAssignment, User
from app.services.project_overview import (
    canonical_ids,
    load_leaf_tasks,
    load_staffing,
    person_day_weights,
    project_activity,
    round_days,
    task_state,
)

ROLE_LABELS = dict(ProjectAssignment.ROLE_CHOICES)
LEAD_LABEL = 'Phụ trách dự án'
ROLE_ORDER = {'lead': 0, 'manager': 1, 'chief_commander': 2, 'deputy_commander': 3, 'supervisor': 4, 'technician': 5}


def _person_base(user: User) -> dict:
    return {
        'user_id': user.id,
        'name': user.full_name or user.username,
        'employee_code': user.employee_code or '',
        'department': user.department or '',
        'phone': user.phone or '',
        'terminated': bool(user.is_terminated) or (user.status or 'active') != 'active',
        'is_lead': False,
        'assignment_id': None,
        'role': None,
        'role_label': '',
        'member_status': None,
        'participation_from': None,
        'participation_to': None,
        'not_in_team': False,
        'done_days': 0,
        'upcoming_days': 0,
        'today': False,
        'first_work_date': None,
        'last_work_date': None,
        'next_work_date': None,
        'scheduled_until': None,
        'share_percent': 0,
        'tasks': [],
        'tasks_open': 0,
        'tasks_done': 0,
        'tasks_overdue': 0,
        'last_update_at': None,
        'updates_30d': 0,
    }


def _shares(done: Dict[int, float]) -> Dict[int, int]:
    """% ngày công đã làm của từng người, tổng đúng 100 (phần dư lớn nhất nhận thêm 1)."""
    total = sum(done.values())
    if not total:
        return {uid: 0 for uid in done}
    raw = {uid: 100 * v / total for uid, v in done.items()}
    out = {uid: int(v) for uid, v in raw.items()}
    rest = 100 - sum(out.values())
    for uid in sorted(raw, key=lambda u: raw[u] - out[u], reverse=True)[:rest]:
        out[uid] += 1
    return out


def build_project_team(project: Project, *, today: Optional[date] = None) -> dict:
    today = today or timezone.localdate()
    tasks = {t['id']: t for t in load_leaf_tasks(project.id)}
    staffing = load_staffing(project.id)
    memberships = list(ProjectAssignment.objects.filter(project=project))
    pool_rows = list(ProjectTaskAssignment.objects.filter(task__project=project).values_list('task_id', 'user_id'))

    raw_ids = {r['user_id'] for r in staffing} | {m.user_id for m in memberships} | {u for _, u in pool_rows}
    if project.project_manager_id:
        raw_ids.add(project.project_manager_id)
    canon = canonical_ids(raw_ids)
    users = {u.id: u for u in User.objects.filter(id__in=set(canon.values()) | raw_ids)}

    people: Dict[int, dict] = {}

    def person(raw_id: int) -> Optional[dict]:
        uid = canon.get(raw_id, raw_id)
        if uid not in people:
            user = users.get(uid) or users.get(raw_id)
            if user is None:
                return None
            people[uid] = _person_base(user)
            people[uid]['user_id'] = uid
        return people[uid]

    if project.project_manager_id:
        lead = person(project.project_manager_id)
        if lead:
            lead['is_lead'] = True
            lead['role'] = 'lead'
            lead['role_label'] = LEAD_LABEL

    for m in memberships:
        p = person(m.user_id)
        if not p:
            continue
        # Một người hai dòng nhóm (tài khoản + hồ sơ, dữ liệu cũ) → giữ dòng đang tham gia
        if p['assignment_id'] and p['member_status'] == 'active' and m.status != 'active':
            continue
        p['assignment_id'] = m.id
        p['member_status'] = m.status or 'active'
        p['participation_from'] = m.participation_from
        p['participation_to'] = m.participation_to
        if not p['is_lead']:
            p['role'] = m.role or 'technician'
            p['role_label'] = ROLE_LABELS.get(m.role, 'Kỹ thuật công trình')
        else:
            p['member_role_label'] = ROLE_LABELS.get(m.role, '')

    # Ngày công theo người
    weights = person_day_weights(staffing, canon)
    total_done = 0.0
    for uid, days in weights.items():
        p = person(uid)
        if not p:
            continue
        past = [d for d in days if d <= today]
        future = [d for d in days if d > today]
        p['done_days'] = round_days(sum(days[d] for d in past))
        p['upcoming_days'] = round_days(sum(days[d] for d in future))
        p['today'] = today in days
        p['first_work_date'] = min(days) if days else None
        p['last_work_date'] = max(past) if past else None
        p['next_work_date'] = min(future) if future else None
        p['scheduled_until'] = max(future) if future else None
        total_done += sum(days[d] for d in past)

    # Công việc theo người
    # Một ngày làm nhiều công việc vượt 1 công → chia lại theo tỉ lệ ca (cùng luật trần 1 công / ngày)
    day_total: Dict[tuple, float] = defaultdict(float)
    for r in staffing:
        day_total[(canon.get(r['user_id'], r['user_id']), r['work_date'])] += 0.5 if r['shift'] in ('am', 'pm') else 1.0
    per_task: Dict[int, Dict[int, dict]] = defaultdict(dict)
    for r in staffing:
        uid = canon.get(r['user_id'], r['user_id'])
        slot = per_task[uid].setdefault(r['task_id'], {'done': 0.0, 'upcoming': 0.0, 'pool': False})
        w = 0.5 if r['shift'] in ('am', 'pm') else 1.0
        total = day_total[(uid, r['work_date'])]
        if total > 1:
            w = w / total
        if r['work_date'] <= today:
            slot['done'] += w
        else:
            slot['upcoming'] += w
    for task_id, raw_uid in pool_rows:
        uid = canon.get(raw_uid, raw_uid)
        per_task[uid].setdefault(task_id, {'done': 0.0, 'upcoming': 0.0, 'pool': True})['pool'] = True

    for uid, by_task in per_task.items():
        p = person(uid)
        if not p:
            continue
        rows = []
        for task_id, slot in by_task.items():
            t = tasks.get(task_id)
            if t is None:  # việc cha (nhóm) — không tính
                continue
            state = task_state(t, today)
            rows.append({
                'task_id': task_id,
                'name': t['name'],
                'phase_name': t.get('phase__name') or '',
                'item_name': t.get('item__name') or '',
                'start_date': t.get('start_date'),
                'due_date': t.get('due_date'),
                'progress': int(t.get('progress_percent') or 0),
                'state': state,
                'done_days': round(slot['done'], 1),
                'upcoming_days': round(slot['upcoming'], 1),
                'on_grid': slot['done'] > 0 or slot['upcoming'] > 0,
            })
        rows.sort(key=lambda r: (r['state'] == 'done', str(r['due_date'] or '9999'), r['name'].lower()))
        p['tasks'] = rows
        p['tasks_done'] = sum(1 for r in rows if r['state'] == 'done')
        p['tasks_overdue'] = sum(1 for r in rows if r['state'] == 'overdue')
        p['tasks_open'] = len(rows) - p['tasks_done']

    # Cập nhật gần nhất (ảnh / ghi chú / đã làm / sửa công việc)
    activity = project_activity(project, list(project.tasks.values_list('id', flat=True)), limit=500)
    act_canon = canonical_ids({e['user_id'] for e in activity if e.get('user_id')})
    for e in activity:
        if not e.get('user_id'):
            continue
        uid = act_canon.get(e['user_id'], e['user_id'])
        p = people.get(uid)
        if not p:
            continue
        p['updates_30d'] += e.get('count', 1)
        if p['last_update_at'] is None or e['at'] > p['last_update_at']:
            p['last_update_at'] = e['at']

    for p in people.values():
        if not p['is_lead'] and not p['assignment_id']:
            p['not_in_team'] = True
            p['role'] = p['role'] or 'technician'
            p['role_label'] = 'Chưa vào nhóm'

    for uid, pct in _shares({uid: p['done_days'] for uid, p in people.items()}).items():
        people[uid]['share_percent'] = pct

    rows = sorted(
        people.values(),
        key=lambda p: (
            ROLE_ORDER.get(p['role'], 9) if not p['not_in_team'] else 10,
            p['member_status'] == 'inactive' or p['terminated'],
            -p['done_days'],
            p['name'].lower(),
        ),
    )
    roles: Dict[str, int] = defaultdict(int)
    for p in rows:
        roles[p['role_label']] += 1
    return {
        'project_id': project.id,
        'as_of': today,
        'people': rows,
        'summary': {
            'total': len(rows),
            'members': sum(1 for p in rows if p['assignment_id'] or p['is_lead']),
            'not_in_team': sum(1 for p in rows if p['not_in_team']),
            'today': sum(1 for p in rows if p['today']),
            'done_days': round_days(total_done),
            'upcoming_days': round_days(sum(p['upcoming_days'] for p in rows)),
            'has_lead': bool(project.project_manager_id),
            'roles': [{'label': k, 'count': v} for k, v in roles.items()],
        },
    }
