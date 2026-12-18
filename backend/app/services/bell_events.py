"""Chuông thông báo: sự kiện chỉ thêm (append-only) cho Sự cố, Sửa chữa, Dự án, Hạng mục nhỏ,
Bảo trì và cập nhật của người phụ trách (ảnh, đã làm ngày, hoàn thành)."""
from __future__ import annotations

import logging
from datetime import timedelta
from typing import Any, Optional

from django.db.models import Q
from django.utils import timezone

logger = logging.getLogger(__name__)

WORK_EVENT_TYPES = ('work_photo_uploaded', 'work_completed', 'work_day_done')

# Vai trò chỉ nghe chuông Công cụ - Dụng cụ (công cụ - dụng cụ quá hạn trả — FE đọc /equipment-movements/overdue/),
# không nhận sự kiện công việc dù ma trận có tích Xem module khác.
MATERIALS_ONLY_ROLES = frozenset({'warehouse_keeper'})

# entity_type của sự kiện tạo / giao → module quyền Xem tương ứng (ma trận tab Vai trò).
ENTITY_MODULES = {
    'incident': ('incidents', 'assignments_incidents'),
    'repair': ('repairs',),
    'project': ('projects',),
    'construction_work': ('assignments_construction',),
    'construction': ('assignments_construction',),
    'maintenance': ('assignments_maintenance',),
}


def _actor_name(user) -> str:
    if not user:
        return ''
    return getattr(user, 'full_name', None) or getattr(user, 'username', '') or ''


def _resolve_actor(actor=None, instance=None):
    if actor is not None:
        return actor
    created_by = getattr(instance, 'created_by', None) if instance is not None else None
    if created_by is not None:
        return created_by
    from app.middleware.current_user import get_current_user
    return get_current_user()


def _maybe_prune() -> None:
    from app.models import BELL_EVENT_MAX_ROWS, BELL_EVENT_RETENTION_DAYS, BellEvent

    try:
        cutoff = timezone.now() - timedelta(days=BELL_EVENT_RETENTION_DAYS)
        BellEvent.objects.filter(created_at__lt=cutoff).delete()
        total = BellEvent.objects.count()
        if total <= BELL_EVENT_MAX_ROWS:
            return
        threshold_id = (
            BellEvent.objects.order_by('-id')
            .values_list('id', flat=True)[BELL_EVENT_MAX_ROWS - 1]
        )
        if threshold_id:
            BellEvent.objects.filter(id__lt=threshold_id).delete()
    except Exception:
        logger.exception('[bell_events] prune failed')


def _led_work_q(leader_ids) -> Q:
    from app.models import ConstructionWork, Incident, PersonnelTask, Project, Repair

    return (
        Q(entity_type='incident', entity_id__in=Incident.objects.filter(leader_id__in=leader_ids).values('id'))
        | Q(entity_type='repair', entity_id__in=Repair.objects.filter(leader_id__in=leader_ids).values('id'))
        | Q(entity_type='project', entity_id__in=Project.objects.filter(project_manager_id__in=leader_ids).values('id'))
        | Q(
            entity_type__in=('construction', 'construction_work'),
            entity_id__in=ConstructionWork.objects.filter(leader_id__in=leader_ids).values('id'),
        )
        | Q(
            entity_type='maintenance',
            entity_id__in=PersonnelTask.objects.filter(
                work_type='maintenance',
                leader_id__in=leader_ids,
            ).values('id'),
        )
    )


def filter_bell_queryset_for_user(queryset, user):
    """Chuông theo ma trận quyền.

    - Thủ kho (`MATERIALS_ONLY_ROLES`): không có sự kiện công việc, chuông chỉ có Công cụ - Dụng cụ.
    - Vai trò giới hạn (kỹ thuật viên, QL dự án): chỉ việc mình phụ trách.
    - Còn lại: sự kiện tạo / giao của module có quyền Xem; cập nhật của người phụ trách
      (ảnh, đã làm ngày, hoàn thành) cần quyền «Xem tất cả» của Bảng công việc — link mở ở đó.
    """
    from app.permissions import is_scoped_role, user_has_module_action
    from app.services.staff_task_service import task_subject_ids, user_oversees_tasks

    if getattr(user, 'role', None) in MATERIALS_ONLY_ROLES:
        return queryset.none()

    if is_scoped_role(user):
        leader_ids = list(task_subject_ids(user))
        if not leader_ids:
            return queryset.none()
        return queryset.filter(_led_work_q(leader_ids))

    entity_types = [
        entity_type
        for entity_type, modules in ENTITY_MODULES.items()
        if any(user_has_module_action(user, module, 'view') for module in modules)
    ]
    allowed = Q(entity_type__in=entity_types) & ~Q(event_type__in=WORK_EVENT_TYPES)
    if user_oversees_tasks(user):
        allowed |= Q(event_type__in=WORK_EVENT_TYPES)
    return queryset.filter(allowed)


def leader_name(user_id) -> str:
    if not user_id:
        return ''
    from app.models import User

    row = User.objects.filter(pk=user_id).values('full_name', 'username').first() or {}
    return row.get('full_name') or row.get('username') or ''


def record_bell_event(
    event_type: str,
    *,
    actor=None,
    instance=None,
    entity_type: str = '',
    entity_id: Optional[int] = None,
    entity_label: str = '',
    metadata: Optional[dict[str, Any]] = None,
    push: bool = True,
) -> None:
    """Best-effort insert — never raises to callers. `push=False`: không gửi thông báo đẩy."""
    actor = _resolve_actor(actor=actor, instance=instance)
    if actor is None:
        return

    try:
        from app.models import BellEvent

        event = BellEvent.objects.create(
            event_type=event_type,
            actor=actor,
            actor_name=_actor_name(actor),
            entity_type=entity_type or '',
            entity_id=entity_id,
            entity_label=(entity_label or '')[:512],
            metadata=metadata or {},
        )
        _maybe_prune()
    except Exception:
        logger.exception('[bell_events] record failed type=%s', event_type)
        return

    if not push:
        return
    # Thông báo đẩy tới điện thoại / máy tính (sau commit, luồng nền, không bao giờ raise).
    from app.services.web_push import queue_bell_event

    queue_bell_event(event.id)
