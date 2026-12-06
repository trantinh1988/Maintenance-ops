"""
Tổng quan một dự án (tab Tổng quan + dải tóm tắt của Bảng tiến độ) — MỘT nguồn số liệu.

Định nghĩa (chốt 2026-11-12, dùng chung cho tab Tổng quan, dải tóm tắt, ngăn «Cần xử lý»,
tab Nhân sự — FE không tự tính lại):

- **Công việc** = Công việc lá (không có công việc con; việc cha chỉ là nhóm, tránh đếm hai lần).
- Mỗi công việc thuộc đúng MỘT tình trạng (tổng các nhóm = tổng công việc), ưu tiên từ trên xuống:
  Hoàn thành (status completed hoặc 100%) → Quá hạn (status overdue hoặc qua hạn mà chưa xong,
  khớp `overdue_task_q`) → Tạm dừng → Đang làm (status in_progress hoặc tiến độ > 0) → Chưa bắt đầu.
- Danh sách cần xử lý (một công việc có thể nằm ở nhiều nhóm): Quá hạn · Đến hạn ≤ 7 ngày ·
  Trễ bắt đầu (chưa bắt đầu mà đã qua ngày bắt đầu) · Chưa phân công (không có người trên lưới
  theo ngày lẫn danh sách người thực hiện) · Thiếu ngày (thiếu ngày bắt đầu hoặc hạn).
- **Ngày công** = ô lưới Phân công: cả ngày = 1, ca sáng / chiều = 0,5; một người một ngày tối đa
  1 công dù làm nhiều công việc (cùng luật Lịch công tác / KPI). «Đã làm» = ngày ≤ hôm nay,
  «Sắp tới» = sau hôm nay.
- **Tiến độ** = `overall_progress` (thực tế) so với `planned_progress` (kế hoạch theo thời gian)
  do rollup tính; lệch > 5 điểm = Vượt / Chậm (`calc_schedule_status`).
- **Ước tính hoàn thành** = tốc độ trung bình từ ngày bắt đầu tới hôm nay (điểm % / ngày) kéo dài
  tới 100%; chỉ khi đang thực hiện và đã có tiến độ.
"""
from __future__ import annotations

import logging
import math
import re
from collections import defaultdict
from datetime import date, datetime, time, timedelta
from typing import Dict, Iterable, List, Optional

from django.db.models import Q
from django.utils import timezone

from app.models import (
    ActivityLog,
    Project,
    ProjectPhase,
    ProjectTask,
    ProjectTaskAssignment,
    ProjectTaskDailyStaffing,
    User,
    WorkDailyNote,
    WorkPhoto,
)
from app.services.project_planned_progress import SCHEDULE_STATUS_THRESHOLD, calc_schedule_status

DUE_SOON_DAYS = 7
ACTIVITY_DAYS = 30
ACTIVITY_LIMIT = 40
ATTENTION_LIMIT = 200
FINISHED_STATUSES = ('accepted', 'closed', 'cancelled')
SHIFT_WEIGHT = {'full': 1.0, 'am': 0.5, 'pm': 0.5}

TASK_STATES = (
    ('done', 'Hoàn thành'),
    ('overdue', 'Quá hạn'),
    ('on_hold', 'Tạm dừng'),
    ('in_progress', 'Đang làm'),
    ('not_started', 'Chưa bắt đầu'),
)
TASK_STATE_LABEL = dict(TASK_STATES)

TASK_FIELDS = (
    'id', 'name', 'parent_task_id', 'status', 'progress_percent', 'start_date', 'due_date',
    'completed_date', 'phase_id', 'item_id', 'phase__name', 'item__name',
)


# ───────────────────────────── công việc ─────────────────────────────

def load_leaf_tasks(project_id: int) -> List[dict]:
    rows = list(ProjectTask.objects.filter(project_id=project_id).values(*TASK_FIELDS))
    parent_ids = {r['parent_task_id'] for r in rows if r['parent_task_id']}
    return [r for r in rows if r['id'] not in parent_ids]


def is_task_done(task: dict) -> bool:
    return task.get('status') == 'completed' or int(task.get('progress_percent') or 0) >= 100


def task_state(task: dict, today: date) -> str:
    if is_task_done(task):
        return 'done'
    due = task.get('due_date')
    if task.get('status') == 'overdue' or (due and due < today):
        return 'overdue'
    if task.get('status') == 'on_hold':
        return 'on_hold'
    if task.get('status') == 'in_progress' or int(task.get('progress_percent') or 0) > 0:
        return 'in_progress'
    return 'not_started'


# ───────────────────────────── ngày công ─────────────────────────────

def load_staffing(project_id: int) -> List[dict]:
    return list(
        ProjectTaskDailyStaffing.objects.filter(task__project_id=project_id)
        .values('task_id', 'user_id', 'work_date', 'shift')
    )


def canonical_ids(user_ids: Iterable[int]) -> Dict[int, int]:
    """Tài khoản đăng nhập có liên kết hồ sơ → hồ sơ (một người một mã)."""
    ids = {int(u) for u in user_ids if u}
    if not ids:
        return {}
    links = dict(User.objects.filter(id__in=ids).values_list('id', 'staff_profile_id'))
    return {uid: (links.get(uid) or uid) for uid in ids}


def person_day_weights(staffing: List[dict], canon: Dict[int, int]) -> Dict[int, Dict[date, float]]:
    """{người: {ngày: công}} — cộng các ca trong ngày rồi cắt ở 1 công."""
    acc: Dict[int, Dict[date, float]] = defaultdict(lambda: defaultdict(float))
    for row in staffing:
        uid = canon.get(row['user_id'], row['user_id'])
        acc[uid][row['work_date']] += SHIFT_WEIGHT.get(row['shift'] or 'full', 1.0)
    return {uid: {d: min(1.0, w) for d, w in days.items()} for uid, days in acc.items()}


def round_days(value: float) -> float:
    return round(float(value or 0) * 2) / 2


# ───────────────────────────── tổng quan ─────────────────────────────

def _project_dates(project: Project, tasks: List[dict]):
    start = project.start_date or min((t['start_date'] for t in tasks if t['start_date']), default=None)
    end = project.planned_end_date or max((t['due_date'] for t in tasks if t['due_date']), default=None)
    return start, end


def _verdict(project: Project, actual: int, planned: int) -> dict:
    variance = actual - planned
    if project.status == 'cancelled':
        return {'key': 'cancelled', 'label': 'Đã hủy', 'tone': 'neutral'}
    if project.status in ('accepted', 'closed'):
        return {'key': 'finished', 'label': 'Đã nghiệm thu' if project.status == 'accepted' else 'Đã đóng', 'tone': 'success'}
    if actual >= 100:
        return {'key': 'complete', 'label': 'Đủ 100% — chờ nghiệm thu', 'tone': 'success'}
    if project.status == 'planning':
        return {'key': 'planning', 'label': 'Chưa triển khai', 'tone': 'neutral'}
    status = calc_schedule_status(variance)
    if status == 'behind':
        return {'key': 'behind', 'label': f'Chậm {abs(variance)}% so với kế hoạch', 'tone': 'danger' if variance <= -15 else 'warning'}
    if status == 'ahead':
        return {'key': 'ahead', 'label': f'Vượt {variance}% so với kế hoạch', 'tone': 'success'}
    return {'key': 'on_track', 'label': 'Đúng tiến độ', 'tone': 'info'}


PLAN_COVERAGE_MIN = 50  # % thời gian dự án mà các Công việc lá phải phủ (lộ trình G2)


def plan_coverage(project: Project, tasks: List[dict], phases: List[dict]) -> dict:
    """Kế hoạch đã đủ để so tiến độ chưa (lộ trình G2, 2026-12-03).

    `incomplete` khi có giai đoạn chưa có Công việc lá nào, hoặc khoảng ngày của các Công việc lá (hợp các
    đoạn bắt đầu → hạn) phủ < `PLAN_COVERAGE_MIN` % thời gian dự án. Khi đó % kế hoạch (`planned_progress`,
    `calc_planned_progress` KHÔNG đổi — quyết định G1) chỉ dựa trên vài việc đầu nên không kết luận Chậm / Vượt.
    """
    empty = [ph['name'] for ph in phases if ph.get('id') is not None and not ph.get('tasks_total')]
    start, end = _project_dates(project, tasks)
    coverage = None
    if start and end and end >= start:
        total = (end - start).days + 1
        spans = sorted(
            (max(t['start_date'], start), min(t['due_date'], end))
            for t in tasks if t.get('start_date') and t.get('due_date') and t['due_date'] >= t['start_date']
        )
        covered, cur_s, cur_e = 0, None, None
        for s_, e_ in spans:
            if e_ < s_:
                continue
            if cur_e is None or s_ > cur_e + timedelta(days=1):
                if cur_e is not None:
                    covered += (cur_e - cur_s).days + 1
                cur_s, cur_e = s_, e_
            else:
                cur_e = max(cur_e, e_)
        if cur_e is not None:
            covered += (cur_e - cur_s).days + 1
        coverage = round(100 * covered / total)
    low = coverage is not None and coverage < PLAN_COVERAGE_MIN
    if empty:
        label = f'Kế hoạch chưa đủ — {len(empty)} giai đoạn chưa có công việc'
    elif low:
        label = f'Kế hoạch chưa đủ — công việc mới phủ {coverage}% thời gian dự án'
    else:
        label = ''
    return {
        'incomplete': bool(empty or low),
        'empty_phases': empty,
        'coverage_percent': coverage,
        'min_percent': PLAN_COVERAGE_MIN,
        'label': label,
    }


FORECAST_MIN_ELAPSED = 15  # % thời gian dự án đã qua trước khi ước tính ngày xong (chủ app chốt 2026-12-06)


def _health(project: Project, tasks: List[dict], today: date, plan: Optional[dict] = None) -> dict:
    actual = int(project.overall_progress or 0)
    planned = int(project.planned_progress or 0)
    start, end = _project_dates(project, tasks)
    total_days = (end - start).days + 1 if start and end and end >= start else None
    elapsed = None
    if start and total_days:
        elapsed = max(0, min(total_days, (today - start).days + 1))
    days_left = None
    if end and project.status not in FINISHED_STATUSES and actual < 100:
        days_left = (end - today).days

    forecast_end = None
    forecast_delay = None
    forecast_note = None
    if project.status == 'in_progress' and start and today >= start and actual < 100:
        worked = (today - start).days + 1
        time_pct = 100 * elapsed / total_days if elapsed is not None and total_days else None
        if plan and plan.get('incomplete'):
            forecast_note = 'Kế hoạch chưa đủ nên chưa ước tính ngày hoàn thành'
        elif time_pct is not None and time_pct < FORECAST_MIN_ELAPSED:
            forecast_note = f'Ước tính khi dự án đã qua {FORECAST_MIN_ELAPSED}% thời gian'
        elif actual <= 0:
            forecast_note = 'Chưa có tiến độ để ước tính ngày hoàn thành'
        else:
            rate = actual / worked
            forecast_end = today + timedelta(days=math.ceil((100 - actual) / rate))
            if end:
                forecast_delay = (forecast_end - end).days
    verdict = _verdict(project, actual, planned)
    if plan and plan.get('incomplete') and verdict['key'] in ('behind', 'ahead', 'on_track'):
        verdict = {'key': 'plan_incomplete', 'label': plan['label'], 'tone': 'warning'}
    return {
        'actual': actual,
        'planned': planned,
        'variance': actual - planned,
        'threshold': SCHEDULE_STATUS_THRESHOLD,
        'verdict': verdict,
        'plan': plan,
        'start_date': start,
        'end_date': end,
        'total_days': total_days,
        'elapsed_days': elapsed,
        'time_percent': round(100 * elapsed / total_days) if elapsed is not None and total_days else None,
        'days_left': days_left,
        'forecast_end': forecast_end,
        'forecast_delay_days': forecast_delay,
        'forecast_note': forecast_note,
        'acceptance_date': project.acceptance_date,
        'closed_date': project.closed_date,
    }


def _task_row(task: dict, today: date, assignees: Dict[int, List[str]]) -> dict:
    due = task.get('due_date')
    return {
        'id': task['id'],
        'name': task['name'],
        'phase_name': task.get('phase__name') or '',
        'item_name': task.get('item__name') or '',
        'start_date': task.get('start_date'),
        'due_date': due,
        'progress': int(task.get('progress_percent') or 0),
        'state': task_state(task, today),
        'days_left': (due - today).days if due else None,
        'assignees': assignees.get(task['id'], []),
    }


def _attention(tasks: List[dict], today: date, staffed: set, pool: Dict[int, set],
               names: Dict[int, List[str]]):
    groups = {'overdue': [], 'due_soon': [], 'late_start': [], 'unassigned': [], 'no_dates': []}
    for t in tasks:
        state = task_state(t, today)
        if state == 'done':
            continue
        row = _task_row(t, today, names)
        if state == 'overdue':
            groups['overdue'].append(row)
        elif row['days_left'] is not None and row['days_left'] <= DUE_SOON_DAYS:
            groups['due_soon'].append(row)
        if state == 'not_started' and t.get('start_date') and t['start_date'] < today:
            groups['late_start'].append(row)
        if t['id'] not in staffed and not pool.get(t['id']):
            groups['unassigned'].append(row)
        if not t.get('start_date') or not t.get('due_date'):
            groups['no_dates'].append(row)
    groups['overdue'].sort(key=lambda r: r['days_left'] if r['days_left'] is not None else 0)
    groups['due_soon'].sort(key=lambda r: r['days_left'])
    groups['late_start'].sort(key=lambda r: str(r['start_date']))
    groups['unassigned'].sort(key=lambda r: str(r['start_date'] or '9999'))
    return {k: v[:ATTENTION_LIMIT] for k, v in groups.items()}, {k: len(v) for k, v in groups.items()}


def _phase_verdict(ph_tasks, states, actual, planned, start, finish, today) -> dict:
    """Nhãn tình trạng của một giai đoạn (chủ app chốt 2026-12-06: giai đoạn chưa làm
    không bao giờ báo «Đúng tiến độ»).

    Không có Công việc → «Chưa có công việc»; mọi Công việc xong → «Xong»; không Công việc
    nào có ngày → «Chưa lên lịch»; qua ngày kết thúc mà chưa 100% → «Trễ N ngày».
    Chưa làm (0%, không Công việc nào đang làm / xong): bắt đầu sau hôm nay → «Bắt đầu dd/mm»,
    đúng hôm nay → «Bắt đầu hôm nay», đã qua ngày bắt đầu → «Chậm X%» khi kế hoạch đã vượt
    ngưỡng, không thì «Trễ bắt đầu N ngày». Đã làm → so thực tế với kế hoạch (±ngưỡng).
    """
    if not ph_tasks:
        return {'key': 'empty', 'label': 'Chưa có công việc', 'tone': 'neutral'}
    if states.count('done') == len(ph_tasks):
        return {'key': 'done', 'label': 'Xong', 'tone': 'success'}
    if not start and not finish:
        return {'key': 'unscheduled', 'label': 'Chưa lên lịch', 'tone': 'warning'}
    if finish and finish < today and actual < 100:
        return {'key': 'late', 'label': f'Trễ {(today - finish).days} ngày', 'tone': 'danger'}
    not_started = actual == 0 and not any(s in ('in_progress', 'done') for s in states)
    if not_started:
        if not start:
            return {'key': 'not_started', 'label': 'Chưa bắt đầu', 'tone': 'neutral'}
        if start > today:
            return {'key': 'upcoming', 'label': f'Bắt đầu {start:%d/%m}', 'tone': 'neutral'}
        if start == today:
            return {'key': 'starting', 'label': 'Bắt đầu hôm nay', 'tone': 'info'}
        if planned > SCHEDULE_STATUS_THRESHOLD:
            return {'key': 'behind', 'label': f'Chậm {planned}%', 'tone': 'warning'}
        return {'key': 'late_start', 'label': f'Trễ bắt đầu {(today - start).days} ngày', 'tone': 'warning'}
    s = calc_schedule_status(actual - planned)
    if s == 'behind':
        return {'key': 'behind', 'label': f'Chậm {planned - actual}%', 'tone': 'warning'}
    if s == 'ahead':
        return {'key': 'ahead', 'label': f'Vượt {actual - planned}%', 'tone': 'success'}
    return {'key': 'on_track', 'label': 'Đúng tiến độ', 'tone': 'info'}


def _phase_shares(project: Project, phases: list, today: date) -> List[float]:
    """Tỉ trọng (%) của từng giai đoạn (+ nhóm việc chưa gắn giai đoạn, nếu có) trong % cả dự án —
    cùng số liệu + chuỗi trọng số mà rollup dùng (`project_rollup`), để người xem hiểu vì sao
    giai đoạn 100% mà cả dự án chỉ vài %."""
    from app.services.progress.config import resolve_strategy_order
    from app.services.progress.strategies import rollup_shares
    from app.services.project_rollup import _orphan_bucket_metrics, _phase_metrics

    strategy = getattr(project, 'rollup_strategy', None) or 'default'
    metrics = [_phase_metrics(p) for p in phases]
    orphan = list(ProjectTask.objects.filter(project=project, parent_task_id__isnull=True, phase_id__isnull=True))
    if orphan:
        metrics.append(_orphan_bucket_metrics(orphan, today, rollup_strategy=strategy))
    if not metrics:
        return []
    shares = rollup_shares(metrics, exclude_virtual=False, strategy_order=resolve_strategy_order(strategy))
    return [round(100 * s, 1) for s in shares]


def _phases(project: Project, tasks: List[dict], today: date) -> List[dict]:
    by_phase: Dict[Optional[int], List[dict]] = defaultdict(list)
    for t in tasks:
        by_phase[t.get('phase_id')].append(t)
    rows = []
    phases = list(ProjectPhase.objects.filter(project=project).order_by('order', 'id'))
    shares = _phase_shares(project, phases, today)
    for idx, ph in enumerate(phases):
        ph_tasks = by_phase.get(ph.id, [])
        actual = int(ph.progress_percent or 0)
        planned = int(ph.planned_progress or 0)
        finish = ph.planned_end_date or max((t['due_date'] for t in ph_tasks if t['due_date']), default=None)
        start = ph.start_date or min((t['start_date'] for t in ph_tasks if t['start_date']), default=None)
        states = [task_state(t, today) for t in ph_tasks]
        done = states.count('done')
        verdict = _phase_verdict(ph_tasks, states, actual, planned, start, finish, today)
        rows.append({
            'id': ph.id,
            'name': ph.name,
            'actual': actual,
            'planned': planned,
            'variance': actual - planned,
            'start_date': start,
            'finish_date': finish,
            'tasks_total': len(ph_tasks),
            'tasks_done': done,
            'tasks_overdue': states.count('overdue'),
            'share': shares[idx] if idx < len(shares) else None,
            'verdict': verdict,
        })
    loose = by_phase.get(None) or []
    if loose and rows:
        states = [task_state(t, today) for t in loose]
        rows.append({
            'id': None, 'name': 'Chưa gắn giai đoạn', 'actual': None, 'planned': None, 'variance': None,
            'start_date': None, 'finish_date': None, 'tasks_total': len(loose),
            'tasks_done': states.count('done'), 'tasks_overdue': states.count('overdue'),
            'share': shares[len(rows)] if len(shares) > len(rows) else None,
            'verdict': {'key': 'loose', 'label': '—', 'tone': 'neutral'},
        })
    return rows


def _labor(staffing: List[dict], canon: Dict[int, int], today: date) -> dict:
    weights = person_day_weights(staffing, canon)
    week_start = today - timedelta(days=today.weekday())
    week_end = week_start + timedelta(days=6)
    done = upcoming = week = 0.0
    by_day: Dict[date, float] = defaultdict(float)
    today_ids = []
    for uid, days in weights.items():
        for d, w in days.items():
            by_day[d] += w
            if d <= today:
                done += w
            else:
                upcoming += w
            if week_start <= d <= week_end:
                week += w
            if d == today:
                today_ids.append(uid)
    names = dict(User.objects.filter(id__in=today_ids).values_list('id', 'full_name'))
    peak_day = max(by_day.items(), key=lambda kv: (kv[1], -kv[0].toordinal()), default=None)
    next_day = min((d for d in by_day if d > today), default=None)
    last_day = max((d for d in by_day if d <= today), default=None)
    return {
        'people': len(weights),
        'done_days': round_days(done),
        'upcoming_days': round_days(upcoming),
        'week_days': round_days(week),
        'today_count': len(today_ids),
        'today_names': sorted((names.get(u) or f'#{u}' for u in today_ids), key=str.lower),
        'peak_date': peak_day[0] if peak_day else None,
        'peak_days': round_days(peak_day[1]) if peak_day else 0,
        'last_work_date': last_day,
        'next_work_date': next_day,
    }


def _clip(text: str, limit: int = 160) -> str:
    text = ' '.join((text or '').split())
    return text if len(text) <= limit else text[: limit - 1].rstrip() + '…'


def project_activity(project: Project, task_ids: Iterable[int], *, days: int = ACTIVITY_DAYS,
                     limit: int = ACTIVITY_LIMIT) -> List[dict]:
    """Cập nhật gần đây của người làm: ảnh hiện trường, ghi chú ngày, «đã làm ngày này»,
    sửa công việc (tiến độ / trạng thái / ngày). Rollup tự động không tính (không có người)."""
    since = timezone.now() - timedelta(days=days)
    events: List[dict] = []

    photo_groups: Dict[tuple, dict] = {}
    photos = (
        WorkPhoto.objects.filter(source_type='project', source_id=project.id, deleted_at__isnull=True,
                                 created_at__gte=since)
        .values('uploaded_by_id', 'uploaded_by__full_name', 'work_date', 'created_at', 'caption')
        .order_by('-created_at')
    )
    for p in photos:
        key = (p['uploaded_by_id'], p['work_date'])
        g = photo_groups.get(key)
        if g is None:
            photo_groups[key] = {
                'kind': 'photo', 'at': p['created_at'], 'user_id': p['uploaded_by_id'],
                'user_name': p['uploaded_by__full_name'] or '', 'work_date': p['work_date'],
                'count': 1, 'text': _clip(p['caption'] or '', 120),
            }
        else:
            g['count'] += 1
            if not g['text'] and p['caption']:
                g['text'] = _clip(p['caption'], 120)
    events.extend(photo_groups.values())

    notes = WorkDailyNote.objects.filter(source_type='project', source_id=project.id).filter(
        updated_at__gte=since
    ).values('work_date', 'body', 'updated_at', 'updated_by_id', 'updated_by__full_name',
             'done_at', 'done_by_id', 'done_by__full_name')
    for n in notes:
        if (n['body'] or '').strip():
            events.append({
                'kind': 'note', 'at': n['updated_at'], 'user_id': n['updated_by_id'],
                'user_name': n['updated_by__full_name'] or '', 'work_date': n['work_date'],
                'text': _clip(n['body'], 240),
            })
        if n['done_at'] and n['done_at'] >= since:
            events.append({
                'kind': 'day_done', 'at': n['done_at'], 'user_id': n['done_by_id'],
                'user_name': n['done_by__full_name'] or '', 'work_date': n['work_date'], 'text': '',
            })

    ids = [str(i) for i in task_ids]
    if ids:
        label = f'— {project.code} - {project.name}' if project.code and project.name else ''
        logs = (
            ActivityLog.objects.filter(module='projects', object_id__in=ids, timestamp__gte=since,
                                       user__isnull=False, action__in=('create', 'update'))
            .values('timestamp', 'user_id', 'user_display', 'description', 'object_name', 'action')
            .order_by('-timestamp')[: limit * 2]
        )
        for log in logs:
            desc = log['description'] or ''
            if not desc.startswith(('Tạo công việc', 'Cập nhật công việc')):
                continue
            if label and label not in desc:
                continue
            tail = desc.split(label, 1)[1] if label else ''
            detail = tail.rsplit('(', 1)[-1].rstrip(')') if '(' in tail else ''
            events.append({
                'kind': 'task_created' if log['action'] == 'create' else 'task_updated',
                'at': log['timestamp'], 'user_id': log['user_id'], 'user_name': log['user_display'] or '',
                'work_date': None, 'text': log['object_name'] or '', 'detail': detail,
            })

    events.sort(key=lambda e: e['at'], reverse=True)
    return events[:limit]


logger = logging.getLogger(__name__)

TASK_UPDATE_DAYS = 14
_NOTE_LINE = re.compile(r'^(\d{1,2}):(\d{2})\s+(.*)$')


def _match_task(text: str, names: List[tuple]) -> Optional[int]:
    """Ảnh / ghi chú gửi từ nút của một Công việc mang tên việc ở đầu: «Tên việc: …» hoặc đúng tên."""
    text = (text or '').strip()
    if not text:
        return None
    for name, task_id in names:  # tên dài trước để «Lắp camera tầng 2» không khớp nhầm «Lắp camera»
        if text == name or text.startswith(f'{name}:'):
            return task_id
    return None


def task_updates(project: Project, *, days: int = TASK_UPDATE_DAYS) -> Dict[int, dict]:
    """Lần cập nhật gần nhất của NGƯỜI trên từng công việc (Bảng tiến độ đánh dấu «mới cập nhật»).

    Nguồn: sửa công việc (ActivityLog có người — tiến độ, trạng thái, ngày; cả nút Telegram),
    ảnh hiện trường và dòng ghi chú ngày gửi từ nút của Công việc (mang tên việc ở đầu chú thích /
    dòng ghi chú). Ảnh / ghi chú chung của dự án không gắn vào việc nào.
    Trả {task_id: {at, by_id, by, kind, text, count}} — count = số lần cập nhật trong `days` ngày.
    """
    since = timezone.now() - timedelta(days=days)
    rows = list(ProjectTask.objects.filter(project_id=project.id).values_list('id', 'name'))
    if not rows:
        return {}
    names = sorted(((n.strip(), i) for i, n in rows if (n or '').strip()), key=lambda x: -len(x[0]))
    out: Dict[int, dict] = {}

    def push(task_id, at, by_id, by, kind, text='', n=1):
        cur = out.get(task_id)
        if cur is None:
            out[task_id] = {'at': at, 'by_id': by_id, 'by': by or '', 'kind': kind, 'text': text, 'count': n}
            return
        cur['count'] += n
        if at > cur['at']:
            cur.update({'at': at, 'by_id': by_id, 'by': by or '', 'kind': kind, 'text': text})

    label = f'— {project.code} - {project.name}' if project.code and project.name else ''
    logs = (
        ActivityLog.objects.filter(module='projects', object_id__in=[str(i) for i, _ in rows],
                                   timestamp__gte=since, user__isnull=False, action__in=('create', 'update'))
        .values('timestamp', 'user_id', 'user_display', 'description', 'object_id', 'action')
    )
    for log in logs:
        desc = log['description'] or ''
        if not desc.startswith(('Tạo công việc', 'Cập nhật công việc')) or (label and label not in desc):
            continue
        tail = desc.split(label, 1)[1] if label else ''
        detail = tail.rsplit('(', 1)[-1].rstrip(')') if '(' in tail else ''
        push(int(log['object_id']), log['timestamp'], log['user_id'], log['user_display'],
             'task_created' if log['action'] == 'create' else 'task_updated', detail)

    photos = list(WorkPhoto.objects.filter(
        source_type='project', source_id=project.id, deleted_at__isnull=True, created_at__gte=since,
    ).values('id', 'caption', 'created_at', 'uploaded_by_id', 'uploaded_by__full_name'))
    # Nhật ký công trình (GĐ2): ảnh có liên kết Công việc + dòng nhật ký đọc từ bảng mới;
    # chú thích «Tên việc: …» chỉ còn cho ảnh chưa liên kết.
    links: Dict[int, int] = {}
    task_ids = {i for i, _ in rows}
    try:
        from app.models import ProjectTaskLog, ProjectTaskLogLink
        from app.services.project_daily_log import tables_ready

        if tables_ready():
            if photos:
                links = dict(ProjectTaskLogLink.objects.filter(
                    photo_id__in=[p['id'] for p in photos],
                ).values_list('photo_id', 'task_id'))
            for lg in ProjectTaskLog.objects.filter(
                project_id=project.id, updated_at__gte=since, updated_by__isnull=False,
            ).exclude(done_at__isnull=True, body='').values(
                'task_id', 'body', 'done_at', 'updated_at', 'updated_by_id', 'updated_by__full_name',
            ):
                if lg['task_id'] not in task_ids:
                    continue
                body = (lg['body'] or '').strip()
                push(lg['task_id'], lg['updated_at'], lg['updated_by_id'], lg['updated_by__full_name'],
                     'note' if body else 'done', _clip(body, 160) if body else '')
    except Exception:
        logger.warning('task_updates: đọc nhật ký lỗi project=%s', project.id, exc_info=True)
    for ph in photos:
        task_id = links.get(ph['id']) or _match_task(ph['caption'], names)
        if task_id:
            push(task_id, ph['created_at'], ph['uploaded_by_id'], ph['uploaded_by__full_name'], 'photo')

    tz = timezone.get_current_timezone()
    notes = WorkDailyNote.objects.filter(
        source_type='project', source_id=project.id, updated_at__gte=since,
    ).values('work_date', 'body', 'updated_at', 'updated_by_id', 'updated_by__full_name')
    for note in notes:
        for line in (note['body'] or '').splitlines():
            m = _NOTE_LINE.match(line.strip())
            if not m:
                continue
            task_id = _match_task(m.group(3), names)
            if not task_id:
                continue
            hh, mm = int(m.group(1)), int(m.group(2))
            if hh > 23 or mm > 59:
                continue
            at = timezone.make_aware(datetime.combine(note['work_date'], time(hh, mm)), tz)
            if at < since:
                continue
            text = m.group(3).split(':', 1)[1].strip() if ':' in m.group(3) else ''
            push(task_id, at, note['updated_by_id'], note['updated_by__full_name'], 'note', _clip(text, 160))
    return out


def _task_people(task_ids: List[int], staffing: List[dict]):
    """Người trên từng công việc: lưới theo ngày + danh sách người thực hiện."""
    staffed = {r['task_id'] for r in staffing}
    pool: Dict[int, set] = defaultdict(set)
    for task_id, user_id in ProjectTaskAssignment.objects.filter(task_id__in=task_ids).values_list('task_id', 'user_id'):
        pool[task_id].add(user_id)
    people: Dict[int, set] = defaultdict(set)
    for r in staffing:
        people[r['task_id']].add(r['user_id'])
    for task_id, ids in pool.items():
        people[task_id] |= ids
    all_ids = {u for ids in people.values() for u in ids}
    names = dict(User.objects.filter(id__in=all_ids).values_list('id', 'full_name'))
    by_task = {tid: sorted({names.get(u) or f'#{u}' for u in ids}, key=str.lower) for tid, ids in people.items()}
    return staffed, pool, by_task


RECENT_LOG_DAYS = 7  # khối «Nhật ký gần đây» của tab Tổng quan


def _today_and_log(project: Project, tasks: List[dict], today: date) -> dict:
    """Khối «Hôm nay» + «Nhật ký gần đây» của tab Tổng quan (chủ app chốt 2026-12-06), đọc nhật ký
    công trình (`build_daily_log`, cùng nguồn tab Nhật ký).

    `today.tasks` = Công việc lá chưa xong mà kế hoạch phủ hôm nay (bắt đầu ≤ hôm nay ≤ hạn) hoặc có người
    trên lưới hôm nay; mỗi việc: % thực tế, % kế hoạch tới hôm nay (`calc_planned_progress`), người, đã có
    nhật ký hôm nay chưa. `recent_log` = ngày có nhật ký trong `RECENT_LOG_DAYS` ngày, mới nhất trước."""
    from app.services.project_daily_log import build_daily_log
    from app.services.project_planned_progress import calc_planned_progress

    start = today - timedelta(days=RECENT_LOG_DAYS - 1)
    try:
        data = build_daily_log(project, start=start, end=today, today=today)
    except Exception:
        logger.exception('[project_overview] daily log project=%s', project.id)
        data = {'days': []}
    by_day = {d['date']: d for d in data['days']}
    today_entries = {e['task_id']: e for e in (by_day.get(today.isoformat()) or {}).get('entries', [])}

    rows = []
    for t in tasks:
        e = today_entries.get(t['id'])
        planned_on = t['start_date'] and t['due_date'] and t['start_date'] <= today <= t['due_date']
        if is_task_done(t) and not (e and e['has_log']):
            continue
        if not planned_on and not (e and e['people']):
            continue
        rows.append({
            'id': t['id'],
            'name': t['name'],
            'phase': t.get('phase__name') or '',
            'progress': int(t['progress_percent'] or 0),
            'planned': calc_planned_progress(t['start_date'], t['due_date'], today) if planned_on else None,
            'people': [p['name'] for p in (e['people'] if e else [])],
            'has_log': bool(e and e['has_log']),
            'state': task_state(t, today),
        })
    rows.sort(key=lambda r: (r['has_log'], r['phase'].lower(), r['name'].lower()))

    recent = []
    for d in data['days']:
        items = []
        for e in d['entries']:
            if not e['has_log']:
                continue
            text = e['body'].strip() or '; '.join(ln['text'] for ln in e['lines'])
            items.append({
                'task_id': e['task_id'],
                'task_name': e['task_name'],
                'text': _clip(text, 200),
                'progress': e['progress'],
                'done': e['done'],
                'photos': len(e['photos']),
                'by': e['updated_by'] or (e['progress'] or {}).get('by') or e['done_by']
                      or next((p['by'] for p in e['photos'] if p['by']), ''),
            })
        g = d.get('general')
        general = None
        if g:
            general = {
                'text': _clip('; '.join(ln['text'] for ln in g['lines']), 200),
                'photos': len(g['photos']),
            }
        if items or general:
            recent.append({'date': d['date'], 'items': items, 'general': general,
                           'missing': d.get('missing', 0)})
    return {
        'today': {
            'date': today,
            'tasks': rows,
            'logged': sum(1 for r in rows if r['has_log']),
            'total': len(rows),
        },
        'recent_log': {'days': recent, 'from': start, 'to': today},
    }


def build_project_overview(project: Project, *, today: Optional[date] = None) -> dict:
    today = today or timezone.localdate()
    tasks = load_leaf_tasks(project.id)
    staffing = load_staffing(project.id)
    canon = canonical_ids({r['user_id'] for r in staffing})
    staffed, pool, names = _task_people([t['id'] for t in tasks], staffing)

    counts = {key: 0 for key, _ in TASK_STATES}
    for t in tasks:
        counts[task_state(t, today)] += 1
    attention, attention_counts = _attention(tasks, today, staffed, pool, names)

    all_task_ids = ProjectTask.objects.filter(project_id=project.id).values_list('id', flat=True)
    activity = project_activity(project, list(all_task_ids))
    today_events = [e for e in activity if timezone.localtime(e['at']).date() == today]

    lead = project.project_manager
    phases = _phases(project, tasks, today)
    plan = plan_coverage(project, tasks, phases)
    attention_counts['plan_incomplete'] = 1 if plan['incomplete'] else 0
    try:  # nhật ký công trình: ngày đã qua có người trên lưới mà chưa ghi gì (không bắt buộc)
        from app.services.project_daily_log import missing_count

        attention_counts['log_missing'] = missing_count(project, today=today)
    except Exception:
        logger.exception('[project_overview] log_missing project=%s', project.id)
        attention_counts['log_missing'] = 0
    return {
        'project_id': project.id,
        'as_of': today,
        'lead': {'id': lead.id, 'name': lead.full_name or lead.username} if lead else None,
        'health': _health(project, tasks, today, plan),
        'tasks': {
            'total': len(tasks),
            'states': [{'key': k, 'label': label, 'count': counts[k]} for k, label in TASK_STATES],
            'done_percent': round(100 * counts['done'] / len(tasks)) if tasks else 0,
        },
        'attention_counts': attention_counts,
        'attention': attention,
        'phases': phases,
        'labor': _labor(staffing, canon, today),
        **_today_and_log(project, tasks, today),
        'activity': activity,
        # {id công việc: lần cập nhật gần nhất} — Bảng tiến độ đánh dấu «mới cập nhật» từng dòng
        'task_updates': {str(k): v for k, v in task_updates(project).items()},
        'updates': {
            'last_at': activity[0]['at'] if activity else None,
            'last_by': activity[0]['user_name'] if activity else '',
            'today_count': len(today_events),
            'today_photos': sum(e.get('count', 0) for e in today_events if e['kind'] == 'photo'),
        },
    }


# ───────────────────────────── danh sách dự án ─────────────────────────────

LIST_RECENT_HOURS = 24


def project_list_signals(project_ids: Iterable[int], *, today: Optional[date] = None) -> Dict[int, dict]:
    """Cột «Cần chú ý» của danh sách Dự án — cùng định nghĩa tab Tổng quan:
    `overdue_tasks` = công việc lá ở tình trạng Quá hạn (`task_state`);
    `last_update_at` / `last_update_by` = lần cập nhật gần nhất của người (ảnh, ghi chú ngày,
    đã làm ngày, sửa công việc — 30 ngày, như `project_activity`);
    `recent_updates` = số cập nhật trong 24 giờ qua; `plan_incomplete` / `plan_label` = `plan_coverage`
    (FE không kết luận Chậm / Vượt khi kế hoạch chưa đủ). Truy vấn gộp cho cả trang (không N+1)."""
    ids = [int(i) for i in project_ids if i]
    if not ids:
        return {}
    today = today or timezone.localdate()
    out = {pid: {'overdue_tasks': 0, 'open_tasks': 0, 'last_update_at': None, 'last_update_by': '',
                 'recent_updates': 0, 'plan_incomplete': False, 'plan_label': ''} for pid in ids}

    rows = list(ProjectTask.objects.filter(project_id__in=ids).values(
        'id', 'project_id', 'parent_task_id', 'status', 'progress_percent', 'due_date',
        'start_date', 'phase_id',
    ))
    parent_ids = {r['parent_task_id'] for r in rows if r['parent_task_id']}
    task_project = {}
    leaves: Dict[int, List[dict]] = defaultdict(list)
    for r in rows:
        task_project[r['id']] = r['project_id']
        if r['id'] in parent_ids:
            continue
        leaves[r['project_id']].append(r)
        state = task_state(r, today)
        if state == 'overdue':
            out[r['project_id']]['overdue_tasks'] += 1
        if state != 'done':
            out[r['project_id']]['open_tasks'] += 1

    # «Kế hoạch chưa đủ» — cùng luật tab Tổng quan (`plan_coverage`), để cột Tiến độ của danh sách không
    # báo «Chậm 32%» cho dự án mới nhập vài công việc đầu (DH26/1014, 05/12/2026: 149 ngày, ngày thứ 3).
    phases_by_project: Dict[int, List[dict]] = defaultdict(list)
    for ph in ProjectPhase.objects.filter(project_id__in=ids).values('id', 'project_id', 'name'):
        count = sum(1 for t in leaves.get(ph['project_id'], []) if t['phase_id'] == ph['id'])
        phases_by_project[ph['project_id']].append({'id': ph['id'], 'name': ph['name'], 'tasks_total': count})
    for project in Project.objects.filter(id__in=ids).only('id', 'start_date', 'planned_end_date'):
        plan = plan_coverage(project, leaves.get(project.id, []), phases_by_project.get(project.id, []))
        out[project.id]['plan_incomplete'] = plan['incomplete']
        out[project.id]['plan_label'] = plan['label']

    since = timezone.now() - timedelta(days=ACTIVITY_DAYS)
    recent = timezone.now() - timedelta(hours=LIST_RECENT_HOURS)

    def push(pid, at, by):
        slot = out.get(pid)
        if slot is None or at is None:
            return
        if at >= recent:
            slot['recent_updates'] += 1
        if slot['last_update_at'] is None or at > slot['last_update_at']:
            slot['last_update_at'] = at
            slot['last_update_by'] = by or ''

    for p in WorkPhoto.objects.filter(
        source_type='project', source_id__in=ids, deleted_at__isnull=True, created_at__gte=since,
    ).values('source_id', 'created_at', 'uploaded_by__full_name'):
        push(p['source_id'], p['created_at'], p['uploaded_by__full_name'])
    for n in WorkDailyNote.objects.filter(
        source_type='project', source_id__in=ids, updated_at__gte=since,
    ).values('source_id', 'body', 'updated_at', 'updated_by__full_name', 'done_at', 'done_by__full_name'):
        if (n['body'] or '').strip():
            push(n['source_id'], n['updated_at'], n['updated_by__full_name'])
        if n['done_at'] and n['done_at'] >= since:
            push(n['source_id'], n['done_at'], n['done_by__full_name'])
    if task_project:
        logs = ActivityLog.objects.filter(
            module='projects', object_id__in=[str(i) for i in task_project], timestamp__gte=since,
            user__isnull=False, action__in=('create', 'update'),
        ).filter(Q(description__startswith='Tạo công việc') | Q(description__startswith='Cập nhật công việc')).values('object_id', 'timestamp', 'user_display')
        for log in logs:
            try:
                pid = task_project.get(int(log['object_id']))
            except (TypeError, ValueError):
                continue
            push(pid, log['timestamp'], log['user_display'])
    return out
