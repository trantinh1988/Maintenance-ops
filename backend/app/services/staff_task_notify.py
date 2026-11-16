"""Chuông và nhật ký khi người phụ trách cập nhật việc."""
from __future__ import annotations

import logging

from app.models import ActivityLog, StaffTask

logger = logging.getLogger(__name__)

PHOTO_UPLOADED = 'work_photo_uploaded'
WORK_COMPLETED = 'work_completed'
WORK_DAY_DONE = 'work_day_done'

SOURCE_LABELS = {
    StaffTask.SOURCE_CONSTRUCTION: 'Hạng mục nhỏ',
    StaffTask.SOURCE_MAINTENANCE: 'Bảo trì',
    StaffTask.SOURCE_INCIDENT: 'Sự cố',
    StaffTask.SOURCE_REPAIR: 'Sửa chữa',
    StaffTask.SOURCE_PROJECT: 'Dự án',
}

SOURCE_MODULES = {
    StaffTask.SOURCE_CONSTRUCTION: 'construction',
    StaffTask.SOURCE_MAINTENANCE: 'maintenance',
    StaffTask.SOURCE_INCIDENT: 'incident',
    StaffTask.SOURCE_REPAIR: 'repair',
    StaffTask.SOURCE_PROJECT: 'projects',
}


def _entity_label(source_type, source_id, task=None):
    if task is None:
        task = (
            StaffTask.objects.filter(source_type=source_type, source_id=source_id)
            .order_by('-id')
            .first()
        )
    fallback = SOURCE_LABELS.get(source_type, 'Công việc')
    if task is None:
        return fallback, None
    title = (task.title or '').strip()
    site = (task.site_name or '').strip()
    if title and site and site.lower() not in title.lower():
        label = f'{title} · {site}'
    else:
        label = title or site or fallback
    return label, task


def _description(event_type, work_date):
    day = work_date.strftime('%d/%m/%Y') if work_date else ''
    if event_type == PHOTO_UPLOADED:
        return f'Đã tải ảnh hiện trường ngày {day}' if day else 'Đã tải ảnh hiện trường'
    if event_type == WORK_COMPLETED:
        return 'Đã xác nhận hoàn thành'
    if event_type == WORK_DAY_DONE:
        return f'Đã xác nhận đã làm ngày {day}' if day else 'Đã xác nhận đã làm ngày này'
    return ''


# Ảnh hiện trường: cùng người + cùng việc + cùng ngày trong cửa sổ này = một chuông
# «Đã tải N ảnh» (trước đây mỗi ảnh một chuông + một thông báo đẩy).
PHOTO_GROUP_MINUTES = 30


def _merge_recent_photo_event(*, actor, source_type, source_id, work_date):
    """Gỡ chuông ảnh gần nhất cùng nhóm, trả số ảnh đã gộp trong đó (0 = chưa có).

    Xóa dòng cũ rồi ghi dòng mới (id mới) để chuông của người khác vẫn hiện «mới».
    """
    from datetime import timedelta

    from django.utils import timezone

    from app.models import BellEvent

    since = timezone.now() - timedelta(minutes=PHOTO_GROUP_MINUTES)
    work_day = work_date.isoformat() if work_date else ''
    rows = BellEvent.objects.filter(
        event_type=PHOTO_UPLOADED,
        actor=actor,
        entity_type=source_type,
        entity_id=source_id,
        created_at__gte=since,
    ).order_by('-id')
    for row in rows[:5]:
        meta = row.metadata or {}
        if (meta.get('work_date') or '') != work_day:
            continue
        count = int(meta.get('photo_count') or 1)
        row.delete()
        return count
    return 0


def notify_lead_action(event_type, *, actor, source_type, source_id, task=None, work_date=None, bell=True):
    """Ghi chuông và nhật ký. Lỗi ghi nhận không làm hỏng thao tác gốc.

    `bell=False`: không ghi chuông (phiếu nguồn đã phát sự kiện tương ứng).
    Ảnh hiện trường gộp theo `PHOTO_GROUP_MINUTES`; chỉ ảnh đầu nhóm gửi thông báo đẩy.
    """
    if actor is None or not event_type:
        return
    try:
        label, task = _entity_label(source_type, source_id, task)
        metadata = {
            'source_type': source_type,
            'source_label': SOURCE_LABELS.get(source_type, ''),
            'work_date': work_date.isoformat() if work_date else '',
            'work_date_label': work_date.strftime('%d/%m/%Y') if work_date else '',
        }
        if task is not None:
            metadata['task_id'] = task.id

        from app.services.bell_events import record_bell_event

        if bell:
            push = True
            if event_type == PHOTO_UPLOADED:
                previous = _merge_recent_photo_event(
                    actor=actor, source_type=source_type, source_id=source_id, work_date=work_date,
                )
                metadata['photo_count'] = previous + 1
                push = previous == 0
            record_bell_event(
                event_type,
                actor=actor,
                entity_type=source_type,
                entity_id=source_id,
                entity_label=label,
                metadata=metadata,
                push=push,
            )
        ActivityLog.log(
            action='create' if event_type == PHOTO_UPLOADED else 'update',
            module=SOURCE_MODULES.get(source_type, 'assignments'),
            object_name=label,
            object_id=source_id,
            description=_description(event_type, work_date),
            user=actor,
        )
    except Exception:
        logger.exception('[staff_task_notify] failed type=%s', event_type)
