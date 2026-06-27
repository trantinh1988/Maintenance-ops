"""In-process domain events — decouple Dashboard, KPI, Notification, Mobile from engines."""
from __future__ import annotations

import logging
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Callable, List, Optional

logger = logging.getLogger(__name__)

EventHandler = Callable[['ProjectUpdatedEvent'], None]

_handlers: List[EventHandler] = []


@dataclass
class ProjectUpdatedEvent:
    project_id: int
    version: int
    source: str
    user_id: Optional[int] = None
    schedule_changes_count: int = 0
    rollup: Optional[dict] = None
    dashboard: Optional[dict] = None
    occurred_at: str = field(default_factory=lambda: datetime.now(timezone.utc).isoformat())

    def to_dict(self) -> dict:
        return {
            'event': 'project.updated',
            'project_id': self.project_id,
            'version': self.version,
            'source': self.source,
            'user_id': self.user_id,
            'schedule_changes_count': self.schedule_changes_count,
            'rollup': self.rollup,
            'dashboard': self.dashboard,
            'occurred_at': self.occurred_at,
        }


def register_project_updated_handler(handler: EventHandler) -> None:
    if handler not in _handlers:
        _handlers.append(handler)


def dispatch_project_updated(event: ProjectUpdatedEvent) -> None:
    for handler in _handlers:
        try:
            handler(event)
        except Exception:
            logger.exception('ProjectUpdated handler failed for project %s', event.project_id)


def _default_log_handler(event: ProjectUpdatedEvent) -> None:
    logger.info(
        'project.updated project_id=%s version=%s source=%s',
        event.project_id,
        event.version,
        event.source,
    )


register_project_updated_handler(_default_log_handler)
