"""Nhật ký công trình của dự án — một dòng = một Công việc × một ngày (chủ app chốt 2026-12-05).

Đọc (giai đoạn 1) — gom ở một chỗ:
- **Người làm + ca**: lưới `ProjectTaskDailyStaffing` (không lưu lại; sửa lưới là nhật ký tự đúng).
- **Ghi chú / Đã làm / % trước → sau**: bảng riêng `ProjectTaskLog` (giai đoạn 2 mới ghi từ web).
- **Ghi chú cũ**: dòng «HH:MM Tên việc: nội dung» trong `WorkDailyNote` của dự án (nút 📝 Telegram)
  → về đúng Công việc; dòng không mang tên việc = **ghi chú chung công trình** của ngày.
- **Ảnh**: `WorkPhoto` của dự án; Công việc lấy từ `ProjectTaskLogLink`, không có thì chú thích
  «Tên việc: …» (`project_overview._match_task`); còn lại = ảnh chung của ngày.

«Chưa có nhật ký» = ngày đã qua, Công việc có người trên lưới mà không có ghi chú / ảnh / Đã làm.
Không bắt buộc ghi — chỉ hiện và đếm (`missing`).

Ghi (giai đoạn 2, `save_entry`):
- **Ai ghi**: người phụ trách dự án (`is_project_lead`, cả tài khoản ↔ hồ sơ) hoặc người có quyền Sửa
  dự án (`projects.edit` + `can_edit_project`) — `can_write`. Người thực hiện chỉ xem.
- Một ô ghi chú / Công việc / ngày; chỉ hôm nay hoặc ngày đã qua. Sửa ghi chú của ngày đã qua có
  nội dung cũ → `ActivityLog` (ai, lúc nào, nội dung cũ).
- **Đã làm** tick theo Công việc; «Đã làm hôm nay» của dự án (`WorkDailyNote.done_at`, Bảng công việc /
  Telegram / KPI / Dashboard đọc) = có ít nhất một Công việc được tick ngày đó (`_sync_project_done`).
- **% trước → sau**: `record_progress` (signal ProjectTask, chỉ Công việc lá) ghi vào dòng của hôm nay;
  % trước giữ giá trị đầu ngày.
- **Nhập % trên Bảng công việc** (chủ app chốt 2026-12-05 chiều, thay «Bảng công việc không đổi %»):
  `set_progress` — cùng người ghi được nhật ký (`can_write`), chỉ Công việc lá, chỉ hôm nay, dự án chưa
  nghiệm thu / đóng / hủy; số tự do 0–100 (tăng hoặc giảm như Bảng tiến độ). Lưu bằng save() đầy đủ nên
  rollup + signal % trước → sau chạy như Bảng tiến độ.
- Ảnh gửi từ một Công việc → `ProjectTaskLogLink` (`link_photo`).
Dòng không còn gì (không ghi chú, không Đã làm, không %) thì xóa.

Lịch chọn ngày (`log_calendar`, 2026-12-06): mọi ngày của dự án có nhật ký (ghi chú / Đã làm / % / ảnh /
ghi chú chung) → `log_days`, ngày chỉ có người trên lưới → `work_days`; `first` / `last` = ngày có nhật ký
đầu tiên / gần nhất (≤ hôm nay). Tab Nhật ký chấm các ngày đó trên lịch và ghi khoảng vào dấu «?».
"""
from __future__ import annotations

from collections import defaultdict
from datetime import date, timedelta
from typing import Dict, List, Optional, Tuple

from django.db import connection, transaction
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
MAX_DAYS = 186  # ~6 tháng / lần xem (2026-12-06, trước 62); lịch chọn ngày có chấm ở ngày có dữ liệu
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
        'id', 'name', 'progress_percent', 'phase__name', 'item__name', 'parent_task__name', 'start_date', 'due_date',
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
            'start_date': r['start_date'],
            'due_date': r['due_date'],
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


def log_calendar(project: Project, *, today: Optional[date] = None) -> dict:
    """Ngày có dữ liệu của cả dự án (không giới hạn khoảng) cho lịch chọn ngày của tab Nhật ký."""
    today = today or timezone.localdate()
    logged = set()
    if tables_ready():
        logged.update(ProjectTaskLog.objects.filter(project_id=project.id).values_list('work_date', flat=True).distinct())
    for day, body, done_at in WorkDailyNote.objects.filter(
        source_type='project', source_id=project.id,
    ).values_list('work_date', 'body', 'done_at'):
        if (body or '').strip() or done_at:
            logged.add(day)
    logged.update(
        WorkPhoto.objects.filter(
            source_type='project', source_id=project.id, deleted_at__isnull=True,
        ).values_list('work_date', flat=True).distinct()
    )
    logged = {d for d in logged if d and d <= today}
    worked = set(
        ProjectTaskDailyStaffing.objects.filter(task__project_id=project.id)
        .values_list('work_date', flat=True).distinct()
    ) - logged
    return {
        'log_days': sorted(d.isoformat() for d in logged),
        'work_days': sorted(d.isoformat() for d in worked if d),
        'first': min(logged).isoformat() if logged else None,
        'last': max(logged).isoformat() if logged else None,
        'max_days': MAX_DAYS,
    }


def missing_count(project: Project, *, today: Optional[date] = None, days: int = DEFAULT_DAYS) -> int:
    """Số dòng «Chưa có nhật ký» trong `days` ngày đã qua (ngăn Cần xử lý)."""
    today = today or timezone.localdate()
    data = build_daily_log(project, start=today - timedelta(days=days), end=today - timedelta(days=1), today=today)
    return data['summary']['missing']


# ---------------------------------------------------------------------------
# Ghi nhật ký (giai đoạn 2)
# ---------------------------------------------------------------------------

BODY_MAX = 2000


def can_write(user, project: Project) -> bool:
    """Người phụ trách dự án, hoặc người có quyền Sửa dự án (ma trận + phạm vi)."""
    from app.permissions import user_has_module_action
    from app.services.project_access import can_edit_project, is_project_lead

    if not user or not getattr(user, 'is_authenticated', False) or project is None:
        return False
    if is_project_lead(user, project):
        return True
    return bool(user_has_module_action(user, 'projects', 'edit') and can_edit_project(user, project))


def _clip(text, limit: int) -> str:
    return (text or '').replace('\r\n', '\n').strip()[:limit]


def _log_history(user, task: ProjectTask, work_date: date, old: str, new: str) -> None:
    from app.models import ActivityLog

    try:
        ActivityLog.log(
            'update', 'projects',
            object_name=f'Nhật ký {work_date:%d/%m/%Y} — {task.name}'[:500],
            object_id=str(task.id),
            description=(
                f'Sửa nhật ký công trình ngày {work_date:%d/%m/%Y} — {task.name}. '
                f'Nội dung cũ: {old[:1500]}'
            ),
            user=user,
        )
    except Exception:  # lịch sử không bao giờ chặn việc lưu
        pass


def _sync_project_done(project_id: int, work_date: date, user) -> None:
    """«Đã làm» của dự án ngày đó = còn ít nhất một Công việc được tick."""
    any_done = ProjectTaskLog.objects.filter(
        project_id=project_id, work_date=work_date, done_at__isnull=False,
    ).order_by('done_at').first()
    note = WorkDailyNote.objects.filter(source_type='project', source_id=project_id, work_date=work_date).first()
    if any_done:
        if note is None:
            WorkDailyNote.objects.create(
                source_type='project', source_id=project_id, work_date=work_date, body='',
                done_at=any_done.done_at, done_by=any_done.done_by, updated_by=user,
            )
        elif note.done_at is None:
            note.done_at = any_done.done_at
            note.done_by = any_done.done_by
            note.updated_by = user
            note.save(update_fields=['done_at', 'done_by', 'updated_by', 'updated_at'])
        return
    if note is not None and note.done_at is not None:
        if (note.body or '').strip():
            note.done_at = None
            note.done_by = None
            note.updated_by = user
            note.save(update_fields=['done_at', 'done_by', 'updated_by', 'updated_at'])
        else:
            note.delete()


def _empty(log: ProjectTaskLog) -> bool:
    return not (log.body or '').strip() and log.done_at is None and log.progress_after is None


def save_entry(user, project: Project, task_id: int, work_date: date, *, body=None, done=None,
               today: Optional[date] = None) -> Optional[ProjectTaskLog]:
    """Ghi / sửa ghi chú và «Đã làm» của một Công việc ngày `work_date`. body / done = None → giữ nguyên."""
    today = today or timezone.localdate()
    if not tables_ready():
        raise DailyLogError('Chưa cập nhật CSDL cho nhật ký công trình.')
    if not can_write(user, project):
        raise PermissionError('Chỉ người phụ trách dự án hoặc người có quyền Sửa dự án được ghi nhật ký.')
    if not isinstance(work_date, date):
        raise DailyLogError('Ngày không hợp lệ.')
    if work_date > today:
        raise DailyLogError('Chỉ ghi nhật ký cho hôm nay hoặc ngày đã qua.')
    task = ProjectTask.objects.filter(id=task_id, project_id=project.id).first()
    if task is None:
        raise DailyLogError('Công việc không thuộc dự án này.')
    if body is None and done is None:
        raise DailyLogError('Không có gì để lưu.')

    with transaction.atomic():
        log = ProjectTaskLog.objects.select_for_update().filter(task=task, work_date=work_date).first()
        created = log is None
        if created:
            log = ProjectTaskLog(project=project, task=task, work_date=work_date, created_by=user)
        old_body = log.body or ''
        if body is not None:
            log.body = _clip(body, BODY_MAX)
        done_changed = False
        if done is not None:
            if done and log.done_at is None:
                log.done_at = timezone.now()
                log.done_by = user
                done_changed = True
            elif not done and log.done_at is not None:
                log.done_at = None
                log.done_by = None
                done_changed = True
        log.updated_by = user
        if _empty(log):
            if not created:
                log.delete()
            log = None
        else:
            log.save()
        if body is not None and work_date < today and old_body.strip() and old_body.strip() != (body or '').strip():
            _log_history(user, task, work_date, old_body, body or '')
        if done_changed:
            _sync_project_done(project.id, work_date, user)
        if log is not None:
            project_id = project.id

            def _start():
                try:
                    from app.services.project_field_start import mark_field_started
                    mark_field_started(project_id, work_date)
                except Exception:
                    pass

            transaction.on_commit(_start)
    return log


PROGRESS_OPEN_STATUSES = ('planning', 'in_progress', 'pending_acceptance')


def set_progress(user, project: Project, task_id: int, value, *, work_date: Optional[date] = None,
                 today: Optional[date] = None) -> ProjectTask:
    """Người phụ trách cập nhật % một Công việc lá ngay trên Bảng công việc (khối «Công việc ngày dd/mm»)."""
    from app.services.project_task_assignment_sync import sync_task_assignment_timestamps

    today = today or timezone.localdate()
    if not can_write(user, project):
        raise PermissionError('Chỉ người phụ trách dự án hoặc người có quyền Sửa dự án được cập nhật %.')
    if work_date is not None and work_date != today:
        raise DailyLogError('Chỉ cập nhật % cho hôm nay.')
    if project.status not in PROGRESS_OPEN_STATUSES:
        raise DailyLogError('Dự án đã nghiệm thu, đóng hoặc hủy — không đổi % được.')
    try:
        value = int(round(float(value)))
    except (TypeError, ValueError):
        raise DailyLogError('% không hợp lệ.')
    if value < 0 or value > 100:
        raise DailyLogError('% phải từ 0 đến 100.')
    with transaction.atomic():
        task = ProjectTask.objects.select_for_update().filter(id=task_id, project_id=project.id).first()
        if task is None:
            raise DailyLogError('Công việc không thuộc dự án này.')
        if ProjectTask.objects.filter(parent_task_id=task.id).exists():
            raise DailyLogError('Công việc tổng hợp từ việc con — cập nhật % từng việc con.')
        if int(task.progress_percent or 0) == value:
            return task
        old_status = task.status
        task.progress_percent = value
        if value >= 100:
            task.status = 'completed'
            if not task.completed_date:
                task.completed_date = today
        else:
            if task.status == 'completed':
                task.status = 'in_progress'
                task.completed_date = None
            elif value > 0 and task.status == 'pending':
                task.status = 'in_progress'
        # save() đầy đủ: rollup dự án (on_commit) + signal ghi % trước → sau vào nhật ký hôm nay.
        task.save()
        sync_task_assignment_timestamps(task, old_status=old_status)
    return task


def link_photo(photo, task: ProjectTask) -> None:
    """Ảnh gửi từ nút / khối của một Công việc → gắn thẳng vào Công việc đó."""
    if not tables_ready() or photo is None or task is None:
        return
    ProjectTaskLogLink.objects.update_or_create(photo=photo, defaults={'task': task})


def record_progress(task: ProjectTask, before, after, user=None, *, today: Optional[date] = None) -> None:
    """% Công việc lá đổi (Bảng tiến độ, nút Telegram / Zalo) → ghi % trước → sau vào dòng hôm nay."""
    if not tables_ready() or before == after or after is None:
        return
    today = today or timezone.localdate()
    log = ProjectTaskLog.objects.filter(task_id=task.id, work_date=today).first()
    if log is None:
        log = ProjectTaskLog(project_id=task.project_id, task_id=task.id, work_date=today, created_by=user)
    if log.progress_after is None:
        log.progress_before = int(before or 0)
    log.progress_after = int(after)
    log.progress_at = timezone.now()
    log.progress_by = user
    if log.progress_before == log.progress_after and not (log.body or '').strip() and log.done_at is None:
        # Đổi rồi đổi lại trong ngày, không còn gì khác → bỏ dòng
        if log.pk:
            log.delete()
        return
    log.updated_by = user or log.updated_by
    log.save()


def day_entries(project: Project, work_date: date, *, user=None, today: Optional[date] = None) -> dict:
    """Khối «Công việc ngày dd/mm» của Bảng công việc: Công việc có người trên lưới + Công việc đã có nhật ký
    ngày đó. Người thực hiện (không ghi được) chỉ thấy Công việc có tên mình."""
    from app.services.people import same_person_ids

    data = build_daily_log(project, start=work_date, end=work_date, today=today)
    day = data['days'][0] if data['days'] else {'entries': [], 'general': None}
    writable = can_write(user, project) if user is not None else False
    entries = day['entries']
    if user is not None and not writable:
        mine = set(same_person_ids(user))
        entries = [e for e in entries if mine & {p['id'] for p in e['people']}]
    today = today or timezone.localdate()
    can_progress = writable and work_date == today and project.status in PROGRESS_OPEN_STATUSES
    # % kế hoạch tới ngày đang xem (cùng luật calc_planned_progress của rollup) → gợi ý «KH hôm nay» trên thẻ
    if entries:
        from app.services.project_planned_progress import calc_planned_progress

        rows = _task_rows(project.id)
        for e in entries:
            info = rows.get(e['task_id']) or {}
            if info.get('start_date') and info.get('due_date'):
                e['planned_today'] = calc_planned_progress(info['start_date'], info['due_date'], work_date)
            else:
                e['planned_today'] = None
    if can_progress and entries:
        parents = set(
            ProjectTask.objects.filter(parent_task_id__in=[e['task_id'] for e in entries])
            .values_list('parent_task_id', flat=True)
        )
        for e in entries:
            e['progress_editable'] = e['task_id'] not in parents
    return {
        'project_id': project.id,
        'date': work_date.isoformat(),
        'can_write': writable,
        'can_progress': can_progress,
        'entries': entries,
        'general': day.get('general') if writable else None,
        'tasks': _tasks_on_day(project.id, work_date, data['tasks']) if writable else [],
    }


def _tasks_on_day(project_id: int, work_date: date, tasks: list) -> list:
    """«Ghi cho Công việc khác» chỉ gợi ý Công việc lá có kế hoạch phủ ngày đó (bắt đầu ≤ ngày ≤ hạn) — người dùng
    chốt 2026-12-05: Bảng công việc cập nhật theo ngày, không liệt kê cả dự án."""
    ids = set(
        ProjectTask.objects.filter(
            project_id=project_id, start_date__lte=work_date, due_date__gte=work_date, subtasks__isnull=True,
        ).values_list('id', flat=True)
    )
    return [t for t in tasks if t['id'] in ids]
