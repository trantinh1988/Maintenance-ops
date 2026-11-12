"""Nút bấm trên tin Dự án — khác 4 loại việc còn lại.

Đơn vị trong tin là một Công việc (ProjectTask), không phải phiếu. Trạng thái Công việc lá do rollup
suy ra từ tiến độ (0% → Chưa bắt đầu / Quá hạn, 1–99% → Đang thực hiện, 100% → Hoàn thành), nên nút
cập nhật tiến độ chứ không đặt trạng thái:

    QL dự án:  0% --[▶️ Bắt đầu (25%)]--> 25% --[50%]/[75%]--> … --[✅ Hoàn thành → Xác nhận]--> 100%
    Người thực hiện: [🗓️ Đã làm hôm nay] — đánh dấu ngày như «Đã làm ngày này» trên Bảng công việc.
    Mọi Công việc 100% + dự án Đang thực hiện: [📤 Chuyển dự án sang Chờ nghiệm thu → Xác nhận].

Chỉ tăng tiến độ (giảm làm trên web). Nghiệm thu / đóng dự án luôn trên web.
QL dự án = Project.project_manager (tài khoản có quyền Sửa dự án đó), nhận qua chat của chính
tài khoản hoặc của hồ sơ nhân viên đã liên kết.
"""
from __future__ import annotations

import logging

from django.db import IntegrityError, transaction
from django.utils import timezone

from app.models import Project, ProjectTask, ProjectTaskDailyStaffing, User, WorkDailyNote

logger = logging.getLogger(__name__)

PROJECT_OPEN = ('planning', 'in_progress', 'pending_acceptance')
# Mức tiến độ của từng nút (callback pt:<chữ>:<id công việc>:<số thứ tự>).
STEP_PERCENT = {'s': 25, 'h': 50, 't': 75}

NOT_YOURS = 'Bạn không được giao việc này.'
PROJECT_NOT_STARTED = 'Công việc chưa bắt đầu (0%). Bấm «Bắt đầu» trước, sau đó mới Hoàn thành.'


def _outcome(*args, **kwargs):
    from app.services.telegram_actions import Outcome
    return Outcome(*args, **kwargs)


def _label(n, text):
    return f'{n}. {text}' if n else text


def _subjects(user):
    from app.services.staff_task_service import task_subject_ids
    return task_subject_ids(user)


def pm_actor(user, project):
    """Tài khoản QL dự án mà chat này đại diện, nếu còn hoạt động và có quyền Sửa dự án."""
    if project is None or not project.project_manager_id:
        return None
    lead_id = project.project_manager_id
    if lead_id not in _subjects(user):
        return None
    # Phụ trách dự án có thể là hồ sơ nhân viên (không đăng nhập) → người thao tác là
    # chính người đó hoặc tài khoản đăng nhập trỏ tới hồ sơ, miễn có quyền Sửa dự án này.
    from django.db.models import Q
    from app.permissions import user_has_module_action
    from app.services.project_access import can_edit_project
    candidates = (
        User.objects.filter(Q(pk=lead_id) | Q(staff_profile_id=lead_id))
        .filter(status='active')
        .order_by('-staff_profile_id', 'id')
    )
    for actor in candidates:
        if actor.is_terminated:
            continue
        # Cùng luật với API công việc dự án: ma trận quyền projects.edit + phạm vi dự án.
        if user_has_module_action(actor, 'projects', 'edit') and can_edit_project(actor, project):
            return actor
    return None


def _has_subtasks(task):
    return ProjectTask.objects.filter(parent_task_id=task.id).exists()


def _progress(task):
    return min(100, max(0, int(task.progress_percent or 0)))


def _ready_for_acceptance(project):
    tasks = ProjectTask.objects.filter(project_id=project.id)
    return project.status == 'in_progress' and tasks.exists() and not tasks.exclude(status='completed').exists()


def entries_for_item(user, task_id, role, n):
    task = ProjectTask.objects.select_related('project').filter(pk=task_id).first()
    if task is None or task.project is None or task.project.status not in PROJECT_OPEN:
        return []
    entries = []
    if role in ('lead', 'both') and not _has_subtasks(task) and pm_actor(user, task.project):
        entries.append(('pt', task.id, n))
    if role in ('executor', 'both'):
        entries.append(('pw', task.id, n))
    return entries


class Renderer:
    """Dựng các dòng nút dự án từ trạng thái hiện tại trong DB."""

    def __init__(self, user, entries, confirming=None):
        self.user = user
        self.confirming = confirming
        task_ids = [obj_id for prefix, obj_id, _n in entries if prefix in ('pt', 'pw')]
        self.tasks = ProjectTask.objects.select_related('project').in_bulk(task_ids) if task_ids else {}
        self.listed_projects = {obj_id for prefix, obj_id, _n in entries if prefix == 'pj'}
        self.pm_projects = []
        self.today = timezone.localdate()

    def rows(self, prefix, obj_id, n, confirming):
        if prefix == 'pt':
            task = self.tasks.get(obj_id)
            if task is None:
                return []
            if task.project_id not in self.pm_projects:
                self.pm_projects.append(task.project_id)
            rows = self._task_rows(task, n, confirming)
            if rows and not confirming and _progress(task) < 100 and task.status != 'completed':
                from app.services.telegram_overtime import project_task_button
                overtime = project_task_button(task, n, self.user)
                if overtime:
                    rows.append([overtime])
            return rows
        if prefix == 'pw':
            task = self.tasks.get(obj_id)
            return self._day_rows(task, n) if task is not None else []
        if prefix == 'pj':
            project = Project.objects.filter(pk=obj_id).first()
            return self._project_rows(project, confirming) if project is not None else []
        return []

    def tail(self):
        rows = []
        for project_id in self.pm_projects:
            if project_id in self.listed_projects:
                continue
            project = Project.objects.filter(pk=project_id).first()
            if project is not None and _ready_for_acceptance(project) and pm_actor(self.user, project):
                rows.extend(self._project_rows(project, self.confirming == ('pj', project_id)))
        return rows

    @staticmethod
    def _task_rows(task, n, confirming):
        data = lambda act: f'pt:{act}:{task.id}:{n}'  # noqa: E731
        progress = _progress(task)
        photo = {'text': '📷 Ảnh', 'callback_data': data('p')}
        note = {'text': '📝 Ghi chú', 'callback_data': data('g')}
        if progress >= 100 or task.status == 'completed':
            from app.services.telegram_photos import within_grace
            done = {'text': _label(n, '☑️ Đã hoàn thành'), 'callback_data': data('i')}
            # Vừa chốt 100%: còn 120 phút để gửi ảnh giai đoạn Hoàn thành.
            return [[done], [photo]] if within_grace(task.updated_at) else [[done]]
        if task.project.status not in PROJECT_OPEN:
            return []
        if progress == 0:
            return [[{'text': _label(n, '▶️ Bắt đầu (25%)'), 'callback_data': data('s')}], [note, photo]]
        if confirming:
            return [[
                {'text': _label(n, '✔️ Xác nhận hoàn thành 100%'), 'callback_data': data('c')},
                {'text': '↩️ Để sau', 'callback_data': data('b')},
            ]]
        row = [
            {'text': f'{percent}%', 'callback_data': data(act)}
            for act, percent in STEP_PERCENT.items() if percent > progress
        ]
        row.append({'text': '✅ Hoàn thành', 'callback_data': data('d')})
        row[0]['text'] = _label(n, row[0]['text'])
        return [row, [note, photo]]

    def _day_rows(self, task, n):
        data = lambda act: f'pw:{act}:{task.id}:{n}'  # noqa: E731
        if task.project is None or task.project.status not in PROJECT_OPEN:
            return []
        done = WorkDailyNote.objects.filter(
            source_type='project', source_id=task.project_id, work_date=self.today, done_at__isnull=False,
        ).exists()
        if done:
            return [[{'text': _label(n, '☑️ Hôm nay đã làm'), 'callback_data': data('i')}]]
        return [[{'text': _label(n, '🗓️ Đã làm hôm nay'), 'callback_data': data('w')}]]

    @staticmethod
    def _project_rows(project, confirming):
        data = lambda act: f'pj:{act}:{project.id}:0'  # noqa: E731
        if project.status == 'pending_acceptance':
            return [[{'text': '☑️ Dự án đang Chờ nghiệm thu', 'callback_data': data('i')}]]
        if not _ready_for_acceptance(project):
            return []
        if confirming:
            return [[
                {'text': '✔️ Xác nhận chuyển Chờ nghiệm thu', 'callback_data': data('c')},
                {'text': '↩️ Để sau', 'callback_data': data('b')},
            ]]
        return [[{'text': '📤 Chuyển dự án sang Chờ nghiệm thu', 'callback_data': data('a')}]]


# ---------------------------------------------------------------- xử lý bấm nút

def _save_progress(task, value, actor):
    from app.services.project_task_assignment_sync import sync_task_assignment_timestamps

    old_status = task.status
    task.progress_percent = value
    if value >= 100:
        task.status = 'completed'
        task.completed_date = timezone.localdate()
    elif task.status == 'pending':
        task.status = 'in_progress'
    # save() đầy đủ: post_save của ProjectTask xếp rollup dự án vào on_commit.
    task.save()
    sync_task_assignment_timestamps(task, old_status=old_status)


def apply_task_action(user, task_id, action):
    """QL dự án cập nhật tiến độ một Công việc."""
    peek = ProjectTask.objects.select_related('project').filter(pk=task_id).first()
    actor = pm_actor(user, peek.project) if peek is not None else None
    if actor is None:
        return _outcome(NOT_YOURS, True)
    src = {'found': True, 'source_type': 'project', 'source_id': peek.project_id}

    with transaction.atomic():
        task = ProjectTask.objects.select_for_update().select_related('project').get(pk=task_id)
        project = task.project
        progress = _progress(task)
        if progress >= 100 or task.status == 'completed':
            when = task.completed_date.strftime('%d/%m/%Y') if task.completed_date else ''
            text = f'Công việc đã hoàn thành{f" ngày {when}" if when else ""}. Không thay đổi gì thêm.'
            return _outcome(text, action != 'i', final=True, **src)
        if project.status not in PROJECT_OPEN:
            return _outcome('Dự án đã nghiệm thu, đóng hoặc hủy. Cập nhật trên trang dự án.', True, final=True, **src)
        if _has_subtasks(task):
            return _outcome('Công việc tổng hợp từ việc con, cập nhật từng việc con.', True, **src)

        if action in STEP_PERCENT:
            target = STEP_PERCENT[action]
            if progress >= target:
                return _outcome(f'Tiến độ đang {progress}%, không giảm qua Telegram.', False, **src)
            _save_progress(task, target, actor)
            text = 'Đã bắt đầu, tiến độ 25%.' if progress == 0 else f'Đã cập nhật tiến độ {target}%.'
            return _outcome(text, False, changed=True, **src)

        if action in ('d', 'c') and progress == 0:
            return _outcome(PROJECT_NOT_STARTED, True, **src)
        if action == 'd':
            return _outcome('Bấm «Xác nhận hoàn thành 100%» để chốt công việc.', False, confirming=True, **src)
        if action == 'c':
            _save_progress(task, 100, actor)
            from app.services.staff_task_service import _notify_lead
            _notify_lead('work_completed', actor=actor, source_type='project', source_id=project.id)
            return _outcome('Đã hoàn thành công việc (100%). Tiến độ dự án tự tính lại.', False, changed=True, **src)
        if action == 'b':
            return _outcome(f'Chưa hoàn thành, tiến độ vẫn {progress}%.', False, **src)
        return _outcome(f'Tiến độ {progress}% · {task.get_status_display()}', False, **src)


def apply_day_action(user, task_id, action):
    """Người thực hiện xác nhận đã làm hôm nay (theo lưới phân công của Công việc)."""
    task = ProjectTask.objects.select_related('project').filter(pk=task_id).first()
    subjects = _subjects(user)
    if task is None or not ProjectTaskDailyStaffing.objects.filter(task_id=task_id, user_id__in=subjects).exists():
        return _outcome(NOT_YOURS, True)
    project = task.project
    src = {'found': True, 'source_type': 'project', 'source_id': project.id}
    if project.status not in PROJECT_OPEN:
        return _outcome('Dự án đã nghiệm thu, đóng hoặc hủy.', True, final=True, **src)
    today = timezone.localdate()
    day_label = today.strftime('%d/%m/%Y')
    note = WorkDailyNote.objects.filter(source_type='project', source_id=project.id, work_date=today).first()
    if action == 'i' or (note is not None and note.done_at):
        if note is not None and note.done_at:
            when = timezone.localtime(note.done_at).strftime('%H:%M')
            return _outcome(f'Ngày {day_label} đã được xác nhận lúc {when}. Không thay đổi gì thêm.', False, **src)
        return _outcome(f'Ngày {day_label} chưa xác nhận.', False, **src)
    if action != 'w':
        return _outcome('Nút không hợp lệ.', True, **src)
    if not ProjectTaskDailyStaffing.objects.filter(task_id=task_id, user_id__in=subjects, work_date=today).exists():
        return _outcome(f'Hôm nay ({day_label}) bạn không có lịch trên công việc này.', True, **src)

    now = timezone.now()
    try:
        with transaction.atomic():
            note, created = WorkDailyNote.objects.select_for_update().get_or_create(
                source_type='project', source_id=project.id, work_date=today,
                defaults={'body': '', 'done_at': now, 'done_by': user, 'updated_by': user},
            )
            if not created:
                if note.done_at:
                    return _outcome(f'Ngày {day_label} đã được xác nhận. Không thay đổi gì thêm.', False, **src)
                note.done_at = now
                note.done_by = user
                note.updated_by = user
                note.save(update_fields=['done_at', 'done_by', 'updated_by', 'updated_at'])
    except IntegrityError:
        # Hai người cùng bấm một lúc: người kia đã ghi xong.
        return _outcome(f'Ngày {day_label} đã được xác nhận. Không thay đổi gì thêm.', False, **src)
    from app.services.staff_task_service import _notify_lead
    _notify_lead('work_day_done', actor=user, source_type='project', source_id=project.id, work_date=today)
    return _outcome(f'Đã xác nhận đã làm hôm nay ({day_label}).', False, changed=True, **src)


def apply_project_action(user, project_id, action):
    """QL dự án chuyển dự án sang Chờ nghiệm thu khi mọi Công việc đã 100%."""
    from app.services.project_lifecycle import STATUS_LABELS, apply_status_change, status_change_error

    peek = Project.objects.filter(pk=project_id).first()
    actor = pm_actor(user, peek)
    if actor is None:
        return _outcome(NOT_YOURS, True)
    src = {'found': True, 'source_type': 'project', 'source_id': project_id}

    with transaction.atomic():
        project = Project.objects.select_for_update().get(pk=project_id)
        if project.status == 'pending_acceptance':
            return _outcome('Dự án đang Chờ nghiệm thu. Nghiệm thu trên trang dự án.', action != 'i', final=True, **src)
        if project.status != 'in_progress':
            label = STATUS_LABELS.get(project.status, project.status)
            return _outcome(f'Dự án đang «{label}», không chuyển sang Chờ nghiệm thu được.', True, final=True, **src)
        remaining = ProjectTask.objects.filter(project_id=project.id).exclude(status='completed').count()
        if remaining or not ProjectTask.objects.filter(project_id=project.id).exists():
            return _outcome(f'Còn {remaining} công việc chưa hoàn thành.', True, **src)
        if action == 'a':
            return _outcome('Bấm «Xác nhận» để chuyển dự án sang Chờ nghiệm thu.', False, confirming=True, **src)
        if action == 'b':
            return _outcome('Để sau, dự án vẫn Đang thực hiện.', False, **src)
        if action != 'c':
            return _outcome('Dự án Đang thực hiện, mọi công việc đã hoàn thành.', False, **src)
        error = status_change_error(project, 'pending_acceptance')
        if error:
            return _outcome(error, True, **src)
        attrs = apply_status_change(project, {'status': 'pending_acceptance'}, actor, timezone.localdate())
        for field, value in attrs.items():
            setattr(project, field, value)
        project.save()
        from app.services.staff_task_service import _align_project_staff_status
        _align_project_staff_status([project.id])
    return _outcome('Đã chuyển dự án sang Chờ nghiệm thu. Nghiệm thu trên trang dự án.', False, changed=True, **src)


HANDLERS = {
    'pt': apply_task_action,
    'pw': apply_day_action,
    'pj': apply_project_action,
}
