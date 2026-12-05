"""Nhật ký công trình của dự án — một dòng = một Công việc × một ngày (chủ app chốt 2026-12-05).

Gom ở một chỗ, chỉ đọc (giai đoạn 1):
- **Người làm + ca**: lưới `ProjectTaskDailyStaffing` (không lưu lại; sửa lưới là nhật ký tự đúng).
- **Ghi chú / Đã làm / % trước → sau**: bảng riêng `ProjectTaskLog` (giai đoạn 2 mới ghi từ web).
- **Ghi chú cũ**: dòng «HH:MM Tên việc: nội dung» trong `WorkDailyNote` của dự án (nút 📝 Telegram)
  → về đúng Công việc; dòng không mang tên việc = **ghi chú chung công trình** của ngày.
- **Ảnh**: `WorkPhoto` của dự án; Công việc lấy từ `ProjectTaskLogLink`, không có thì chú thích
  «Tên việc: …» (`project_overview._match_task`); còn lại = ảnh chung của ngày.

«Chưa có nhật ký» = ngày đã qua, Công việc có người trên lưới mà không có ghi chú / ảnh / Đã làm.
Không bắt buộc ghi — chỉ hiện và đếm (`missing`).
"""
from __future__ import annotations

from collections import defaultdict
from datetime import date, timedelta
from typing import Dict, List, Optional, Tuple

from django.db import connection
from django.utils import timezone

from app.models import (
    Project,
    ProjectTask,
    ProjectTaskDailyStaffing,
    ProjectTaskLog,
    ProjectTaskLogLink,
    User,
    WorkDailyNote,
    WorkPhoto,
)
from app.services.project_overview import _NOTE_LINE, _match_task

DEFAULT_DAYS = 14
MAX_DAYS = 62
SHIFT_LABEL = {'full': 'N', 'am': 'S', 'pm': 'C'}

_TABLES_READY = False


def tables_ready() -> bool:
    global _TABLES_READY
    if _TABLES_READY:
        return True
    try:
        names = set(connection.introspection.table_names())
    except Exception:
        return False
    _TABLES_READY = {'project_task_logs', 'project_task_log_links'} <= names
    return _TABLES_READY


class DailyLogError(ValueError):
    pass


def parse_range(date_from: Optional[str], date_to: Optional[str], *, today: date) -> Tuple[date, date]:
    try:
        end = date.fromisoformat(date_to) if date_to else today
        start = date.fromisoformat(date_from) if date_from else end - timedelta(days=DEFAULT_DAYS - 1)
    except ValueError as exc:
        raise DailyLogError('Ngày không hợp lệ (YYYY-MM-DD).') from exc
    if start > end:
        raise DailyLogError('Ngày bắt đầu sau ngày kết thúc.')
    if (end - start).days + 1 > MAX_DAYS:
        raise DailyLogError(f'Tối đa {MAX_DAYS} ngày mỗi lần xem.')
    return start, end


def _task_rows(project_id: int) -> Dict[int, dict]:
    rows = ProjectTask.objects.filter(project_id=project_id).values(
        'id', 'name', 'progress_percent', 'phase__name', 'item__name', 'parent_task__name', 'start_date',
    )
    out = {}
    for r in rows:
        path = [p for p in (r['phase__name'], r['item__name'], r['parent_task__name']) if p]
        out[r['id']] = {
            'id': r['id'],
            'name': r['name'] or f'Công việc #{r["id"]}',
            'path': ' › '.join(path),
            'start': r['start_date'].isoformat() if r['start_date'] else '',
            'progress': r['progress_percent'] or 0,
        }
    return out


def _clock(dt) -> str:
    return timezone.localtime(dt).strftime('%H:%M') if dt else ''


def build_daily_log(
    project: Project,
    *,
    start: date,
    end: date,
    task_id: Optional[int] = None,
    user_id: Optional[int] = None,
    today: Optional[date] = None,
) -> dict:
    today = today or timezone.localdate()
    tasks = _task_rows(project.id)
    names = sorted(
        ((t['name'].strip(), tid) for tid, t in tasks.items() if t['name'].strip()),
        key=lambda x: -len(x[0]),
    )

    entries: Dict[Tuple[date, int], dict] = {}

    def entry(day: date, tid: int) -> dict:
        key = (day, tid)
        if key not in entries:
            info = tasks.get(tid) or {'id': tid, 'name': f'Công việc #{tid}', 'path': '', 'start': '', 'progress': 0}
            entries[key] = {
                'task_id': tid, 'task_name': info['name'], 'path': info['path'], 'start': info['start'],
                'progress_now': info['progress'], 'people': [], 'body': '', 'lines': [], 'photos': [],
                'done': False, 'done_by': '', 'done_at': '', 'progress': None, 'updated_by': '', 'updated_at': None,
            }
        return entries[key]

    general: Dict[date, dict] = defaultdict(lambda: {'lines': [], 'photos': [], 'done': False, 'done_by': ''})

    # 1. Lưới phân công — người + ca.
    grid = list(
        ProjectTaskDailyStaffing.objects.filter(
            task__project_id=project.id, work_date__gte=start, work_date__lte=end,
        ).values('task_id', 'user_id', 'work_date', 'shift')
    )
    user_names = dict(User.objects.filter(id__in={g['user_id'] for g in grid}).values_list('id', 'full_name'))
    for g in grid:
        e = entry(g['work_date'], g['task_id'])
        e['people'].append({
            'id': g['user_id'],
            'name': user_names.get(g['user_id']) or f'#{g["user_id"]}',
            'shift': SHIFT_LABEL.get(g['shift'], g['shift'] or ''),
        })

    # 2. Nhật ký đã ghi (bảng mới).
    if tables_ready():
        logs = ProjectTaskLog.objects.filter(
            project_id=project.id, work_date__gte=start, work_date__lte=end,
        ).values(
            'task_id', 'work_date', 'body', 'done_at', 'done_by__full_name', 'progress_before',
            'progress_after', 'progress_at', 'progress_by__full_name', 'updated_by__full_name', 'updated_at',
        )
        for lg in logs:
            e = entry(lg['work_date'], lg['task_id'])
            e['body'] = lg['body'] or ''
            e['updated_by'] = lg['updated_by__full_name'] or ''
            e['updated_at'] = lg['updated_at']
            if lg['done_at']:
                e.update(done=True, done_by=lg['done_by__full_name'] or '', done_at=_clock(lg['done_at']))
            if lg['progress_after'] is not None:
                e['progress'] = {
                    'before': lg['progress_before'], 'after': lg['progress_after'],
                    'at': _clock(lg['progress_at']), 'by': lg['progress_by__full_name'] or '',
                }

    # 3. Ghi chú ngày cũ của dự án (Telegram 📝 «HH:MM Tên việc: …»).
    notes = WorkDailyNote.objects.filter(
        source_type='project', source_id=project.id, work_date__gte=start, work_date__lte=end,
    ).values('work_date', 'body', 'done_at', 'done_by__full_name', 'updated_by__full_name')
    for note in notes:
        day = note['work_date']
        if note['done_at']:
            general[day]['done'] = True
            general[day]['done_by'] = note['done_by__full_name'] or ''
        for raw in (note['body'] or '').splitlines():
            line = raw.strip()
            if not line:
                continue
            m = _NOTE_LINE.match(line)
            text, at = line, ''
            if m and int(m.group(1)) <= 23 and int(m.group(2)) <= 59:
                at = f'{int(m.group(1)):02d}:{m.group(2)}'
                text = m.group(3).strip()
            tid = _match_task(text, names)
            if tid:
                body = text.split(':', 1)[1].strip() if ':' in text else ''
                if body:
                    entry(day, tid)['lines'].append({'at': at, 'text': body, 'by': note['updated_by__full_name'] or ''})
            else:
                general[day]['lines'].append({'at': at, 'text': text, 'by': note['updated_by__full_name'] or ''})

    # 4. Ảnh hiện trường.
    photos = list(
        WorkPhoto.objects.filter(
            source_type='project', source_id=project.id, deleted_at__isnull=True,
            work_date__gte=start, work_date__lte=end,
        ).values('id', 'work_date', 'caption', 'phase', 'created_at', 'uploaded_by__full_name').order_by('created_at')
    )
    links = {}
    if tables_ready() and photos:
        links = dict(
            ProjectTaskLogLink.objects.filter(photo_id__in=[p['id'] for p in photos]).values_list('photo_id', 'task_id')
        )
    for ph in photos:
        item = {
            'id': ph['id'], 'caption': ph['caption'] or '', 'phase': ph['phase'],
            'at': _clock(ph['created_at']), 'by': ph['uploaded_by__full_name'] or '',
        }
        tid = links.get(ph['id']) or _match_task(ph['caption'], names)
        if tid and tid in tasks:
            entry(ph['work_date'], tid)['photos'].append(item)
        else:
            general[ph['work_date']]['photos'].append(item)

    # Lọc + đánh dấu thiếu.
    rows = []
    for (day, tid), e in entries.items():
        if task_id and tid != task_id:
            continue
        if user_id and user_id not in {p['id'] for p in e['people']}:
            continue
        e['people'].sort(key=lambda p: p['name'].lower())
        e['has_log'] = bool(e['body'].strip() or e['lines'] or e['photos'] or e['done'] or e['progress'])
        e['missing'] = day < today and bool(e['people']) and not e['has_log']
        e['updated_at'] = e['updated_at'].isoformat() if e['updated_at'] else None
        rows.append((day, e))

    by_day: Dict[date, List[dict]] = defaultdict(list)
    for day, e in rows:
        by_day[day].append(e)
    show_general = not task_id and not user_id
    days = sorted(set(by_day) | (set(general) if show_general else set()), reverse=True)

    out_days = []
    for day in days:
        items = sorted(by_day.get(day, []), key=lambda e: (e['path'].lower(), e['start'] or '9999', e['task_name'].lower()))
        g = general.get(day) if show_general else None
        out_days.append({
            'date': day.isoformat(),
            'entries': items,
            'general': g if g and (g['lines'] or g['photos'] or g['done']) else None,
            'people_count': len({p['id'] for e in items for p in e['people']}),
            'missing': sum(1 for e in items if e['missing']),
        })

    people = {}
    for _day, e in rows:
        for p in e['people']:
            people[p['id']] = p['name']
    return {
        'project_id': project.id,
        'from': start.isoformat(),
        'to': end.isoformat(),
        'days': out_days,
        'tasks': sorted(
            ({'id': t['id'], 'name': t['name'], 'path': t['path']} for t in tasks.values()),
            key=lambda t: (t['path'].lower(), t['name'].lower()),
        ),
        'people': sorted(({'id': i, 'name': n} for i, n in people.items()), key=lambda p: p['name'].lower()),
        'summary': {
            'entries': len(rows),
            'logged': sum(1 for _d, e in rows if e['has_log']),
            'missing': sum(1 for _d, e in rows if e['missing']),
            'photos': sum(len(e['photos']) for _d, e in rows),
        },
    }


def missing_count(project: Project, *, today: Optional[date] = None, days: int = DEFAULT_DAYS) -> int:
    """Số dòng «Chưa có nhật ký» trong `days` ngày đã qua (ngăn Cần xử lý)."""
    today = today or timezone.localdate()
    data = build_daily_log(project, start=today - timedelta(days=days), end=today - timedelta(days=1), today=today)
    return data['summary']['missing']
