"""Ghi sự kiện cho Người nhận giám sát (services/telegram_watch.py): tạo mới, đổi trường chính, hoàn thành.

Chỉ theo dõi trạng thái, người phụ trách, hạn (và tiến độ Công việc dự án): sửa mô tả / ghi chú không báo.
"""
from __future__ import annotations

import logging
from datetime import date, datetime

from django.db.models.signals import post_save, pre_save
from django.utils import timezone

logger = logging.getLogger(__name__)

LEADER = 'Người phụ trách'
STATUS = 'Trạng thái'

# model → (loại sự kiện, {trường: nhãn}, trạng thái = hoàn thành)
WATCHED = {
    'Incident': ('incident', {'status': STATUS, 'leader_id': LEADER, 'execution_end': 'Hạn xử lý'}, {'resolved', 'closed'}),
    'Repair': ('repair', {'status': STATUS, 'leader_id': LEADER, 'expected_return_date': 'Hẹn trả'}, {'completed', 'returned'}),
    'ConstructionWork': ('construction', {'status': STATUS, 'leader_id': LEADER, 'end_date': 'Hạn hoàn thành'}, {'completed'}),
    'PersonnelTask': ('maintenance', {'status': STATUS, 'leader_id': LEADER, 'end_date': 'Ngày kết thúc'}, {'completed', 'done'}),
    'ProjectTask': ('project_task', {'status': STATUS, 'progress_percent': 'Tiến độ', 'due_date': 'Hạn'}, {'completed'}),
    'Project': ('project', {'status': STATUS, 'project_manager_id': 'Phụ trách dự án', 'planned_end_date': 'Kết thúc dự kiến'},
                {'accepted', 'closed'}),
}


# Nhãn trạng thái tiếng Việt (2026-11-12): Sự cố còn nhãn tiếng Anh trong model, Bảo trì (PersonnelTask) không có
# choices → tin Giám sát từng hiện «completed → in_progress». Khớp nhãn với giao diện (incidentRepairLabels.js …).
STATUS_VI = {
    'incident': {'open': 'Ghi nhận', 'pending': 'Chờ thực hiện', 'in_progress': 'Đang làm', 'resolved': 'Hoàn thành',
                 'closed': 'Đã đóng', 'transferred': 'Chờ thực hiện'},
    'maintenance': {'pending': 'Chờ thực hiện', 'active': 'Đang làm', 'in_progress': 'Đang làm',
                    'completed': 'Hoàn thành', 'done': 'Hoàn thành', 'cancelled': 'Đã hủy'},
}
# Dự phòng cho mã / nhãn tiếng Anh còn sót (kể cả sự kiện đã ghi trước khi sửa, dịch lúc gửi tin)
STATUS_FALLBACK = {
    'open': 'Ghi nhận', 'pending': 'Chờ thực hiện', 'received': 'Chờ thực hiện', 'active': 'Đang làm',
    'in_progress': 'Đang làm', 'in progress': 'Đang làm', 'resolved': 'Hoàn thành', 'completed': 'Hoàn thành',
    'done': 'Hoàn thành', 'closed': 'Đã đóng', 'returned': 'Đã trả', 'cancelled': 'Đã hủy', 'canceled': 'Đã hủy',
    'transferred': 'Chờ thực hiện', 'planning': 'Lập kế hoạch', 'pending_acceptance': 'Chờ nghiệm thu',
    'accepted': 'Đã nghiệm thu', 'overdue': 'Quá hạn', 'on_hold': 'Tạm dừng',
}


def status_label(value, source_type=''):
    """Mã trạng thái → nhãn tiếng Việt; chữ đã là tiếng Việt thì giữ nguyên."""
    if value in (None, ''):
        return '—'
    key = str(value).strip()
    mapped = STATUS_VI.get(source_type, {}).get(key)
    return mapped or STATUS_FALLBACK.get(key.lower()) or STATUS_FALLBACK.get(key.lower().replace(' ', '_')) or key


def _skip(instance):
    # Bảo trì: chỉ việc Điều phối (PersonnelTask cũng chứa việc sự cố và kế hoạch thực hiện).
    if type(instance).__name__ == 'PersonnelTask':
        return instance.work_type != 'maintenance' or instance.from_execution_plan
    return False


def _fmt(instance, field, value):
    if value in (None, ''):
        return '—'
    if field.endswith('_id'):
        from app.models import User
        user = User.objects.filter(pk=value).only('full_name', 'username').first()
        return (user.full_name or user.username) if user else f'#{value}'
    if field == 'status':
        spec = WATCHED.get(type(instance).__name__)
        source_type = spec[0] if spec else ''
        if source_type in STATUS_VI:
            return status_label(value, source_type)
        choices = dict(type(instance)._meta.get_field('status').choices or [])
        return status_label(choices.get(value, value), source_type)
    if field == 'progress_percent':
        return f'{value}%'
    if isinstance(value, datetime):
        value = timezone.localtime(value) if timezone.is_aware(value) else value
        return value.strftime('%H:%M %d/%m/%Y') if (value.hour or value.minute) else value.strftime('%d/%m/%Y')
    if isinstance(value, date):
        return value.strftime('%d/%m/%Y')
    return str(value)


def _remember(sender, instance, **kwargs):
    if kwargs.get('raw') or not instance.pk:
        return
    spec = WATCHED.get(sender.__name__)
    fields = list(spec[1]) if spec else []
    update_fields = kwargs.get('update_fields')
    if update_fields is not None:
        names = set(update_fields) | {f'{name}_id' for name in update_fields}
        fields = [field for field in fields if field in names]
    if not fields:
        return
    try:
        instance._tg_watch_prev = sender.objects.filter(pk=instance.pk).values(*fields).first()
    except Exception:
        logger.warning('telegram watch snapshot failed %s#%s', sender.__name__, instance.pk, exc_info=True)


def _changed(sender, instance, created, **kwargs):
    if kwargs.get('raw') or _skip(instance):
        return
    spec = WATCHED.get(sender.__name__)
    if not spec:
        return
    source_type, labels, done = spec
    from app.services.telegram_watch import record, source_label

    if created:
        record(source_type, instance.pk, 'created', label=source_label(source_type, instance.pk))
        return
    prev = getattr(instance, '_tg_watch_prev', None)
    instance._tg_watch_prev = None
    if not prev:
        return
    changes = []
    finished = False
    for field, old in prev.items():
        new = getattr(instance, field, None)
        if old == new:
            continue
        if field == 'status' and new in done and old not in done:
            finished = True
            continue
        changes.append([labels[field], _fmt(instance, field, old), _fmt(instance, field, new)])
    if not changes and not finished:
        return
    record(
        source_type, instance.pk, 'completed' if finished else 'updated',
        label=source_label(source_type, instance.pk), changes=changes,
    )


def _connect():
    from app import models

    for name in WATCHED:
        model = getattr(models, name)
        pre_save.connect(_remember, sender=model, dispatch_uid=f'tg_watch_pre_{name}')
        post_save.connect(_changed, sender=model, dispatch_uid=f'tg_watch_post_{name}')


_connect()
