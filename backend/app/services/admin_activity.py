"""Append-only activity log for admin toast notifications."""
from __future__ import annotations

import logging
from datetime import timedelta
from typing import Any, Optional

from django.utils import timezone

logger = logging.getLogger(__name__)

STATUS_LABELS = {
    'planning': 'Lập kế hoạch',
    'in_progress': 'Đang thực hiện',
    'pending_acceptance': 'Chờ nghiệm thu',
    'accepted': 'Đã nghiệm thu',
    'closed': 'Đã đóng',
    'cancelled': 'Đã hủy',
    'pending': 'Chưa bắt đầu',
    'completed': 'Hoàn thành',
    'overdue': 'Quá hạn',
    'on_hold': 'Tạm dừng',
    'active': 'Đang thực hiện',
    'inactive': 'Ngưng',
    'open': 'Mở',
    'resolved': 'Đã xử lý',
}


def status_label(code: Optional[str]) -> str:
    if not code:
        return '—'
    return STATUS_LABELS.get(code, str(code).replace('_', ' '))


def _actor_name(user) -> str:
    if not user:
        return ''
    return getattr(user, 'full_name', None) or getattr(user, 'username', '') or ''


def _maybe_prune() -> None:
    from app.models import ADMIN_ACTIVITY_MAX_ROWS, ADMIN_ACTIVITY_RETENTION_DAYS, AdminActivityEvent

    try:
        cutoff = timezone.now() - timedelta(days=ADMIN_ACTIVITY_RETENTION_DAYS)
        AdminActivityEvent.objects.filter(created_at__lt=cutoff).delete()
        total = AdminActivityEvent.objects.count()
        if total <= ADMIN_ACTIVITY_MAX_ROWS:
            return
        threshold_id = (
            AdminActivityEvent.objects.order_by('-id')
            .values_list('id', flat=True)[ADMIN_ACTIVITY_MAX_ROWS - 1]
        )
        if threshold_id:
            AdminActivityEvent.objects.filter(id__lt=threshold_id).delete()
    except Exception:
        logger.exception('[admin_activity] prune failed')


def record_admin_activity(
    event_type: str,
    *,
    actor=None,
    entity_type: str = '',
    entity_id: Optional[int] = None,
    entity_label: str = '',
    project_id: Optional[int] = None,
    metadata: Optional[dict[str, Any]] = None,
) -> None:
    """Best-effort insert — never raises to callers."""
    if actor is None:
        from app.middleware.current_user import get_current_user
        actor = get_current_user()
    if actor is None and event_type != 'user_login':
        return

    try:
        from app.models import AdminActivityEvent

        AdminActivityEvent.objects.create(
            event_type=event_type,
            actor=actor,
            actor_name=_actor_name(actor),
            entity_type=entity_type or '',
            entity_id=entity_id,
            entity_label=(entity_label or '')[:512],
            project_id=project_id,
            metadata=metadata or {},
        )
        _maybe_prune()
    except Exception:
        logger.exception('[admin_activity] record failed type=%s', event_type)


def record_user_login(user) -> None:
    record_admin_activity(
        'user_login',
        actor=user,
        entity_type='login',
        entity_id=getattr(user, 'id', None),
        entity_label=_actor_name(user),
        metadata={'role': getattr(user, 'role', '')},
    )


def record_status_change(
    event_type: str,
    *,
    instance,
    entity_type: str,
    entity_label: str,
    project_id: Optional[int] = None,
    old_status: Optional[str] = None,
    new_status: Optional[str] = None,
) -> None:
    if old_status == new_status:
        return
    record_admin_activity(
        event_type,
        entity_type=entity_type,
        entity_id=getattr(instance, 'id', None),
        entity_label=entity_label,
        project_id=project_id,
        metadata={
            'old_status': old_status,
            'new_status': new_status,
            'old_status_label': status_label(old_status),
            'new_status_label': status_label(new_status),
        },
    )
