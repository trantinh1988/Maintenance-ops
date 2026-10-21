"""Append-only bell feed for new Incident/Repair/Project/ConstructionWork."""
from __future__ import annotations

import logging
from datetime import timedelta
from typing import Any, Optional

from django.utils import timezone

logger = logging.getLogger(__name__)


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


def filter_bell_queryset_for_user(queryset, user):
    """Kỹ thuật viên chỉ nghe chuông của việc mình là người phụ trách."""
    from app.services.technician_work_access import is_technician_role, led_user_ids

    if not is_technician_role(user):
        return queryset
    leader_ids = led_user_ids(user)
    if not leader_ids:
        return queryset.none()

    from django.db.models import Q

    from app.models import ConstructionWork, Incident, PersonnelTask, Project, Repair

    return queryset.filter(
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


def record_bell_event(
    event_type: str,
    *,
    actor=None,
    instance=None,
    entity_type: str = '',
    entity_id: Optional[int] = None,
    entity_label: str = '',
    metadata: Optional[dict[str, Any]] = None,
) -> None:
    """Best-effort insert — never raises to callers."""
    actor = _resolve_actor(actor=actor, instance=instance)
    if actor is None:
        return

    try:
        from app.models import BellEvent

        BellEvent.objects.create(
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
