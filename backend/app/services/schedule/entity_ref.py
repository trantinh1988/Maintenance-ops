"""Entity references for multi-level schedule (Project → Phase → Item → Task)."""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from typing import Optional, Tuple

ENTITY_TYPES = ('project', 'phase', 'item', 'task')

FINISH_FIELDS = frozenset({'planned_end_date', 'due_date'})
START_FIELDS = frozenset({'start_date'})


@dataclass(frozen=True)
class EntityRef:
    entity_type: str
    entity_id: int

    def key(self) -> str:
        return f'{self.entity_type}:{self.entity_id}'

    @classmethod
    def from_key(cls, key: str) -> 'EntityRef':
        entity_type, raw_id = key.split(':', 1)
        return cls(entity_type=entity_type, entity_id=int(raw_id))

    @classmethod
    def from_dependency(cls, entity_type: str, entity_id: int) -> 'EntityRef':
        if entity_type not in ENTITY_TYPES:
            raise ValueError(f'Invalid entity_type: {entity_type}')
        return cls(entity_type=entity_type, entity_id=entity_id)


def finish_field_for(entity_type: str) -> str:
    if entity_type == 'task':
        return 'due_date'
    return 'planned_end_date'


def parse_iso_date(value) -> Optional[date]:
    if value is None or value == '':
        return None
    if isinstance(value, date):
        return value
    return date.fromisoformat(str(value)[:10])


def calc_duration(start: Optional[date], finish: Optional[date]) -> Optional[int]:
    if not start or not finish:
        return None
    return max((finish - start).days + 1, 1)


def shift_dates(
    start: Optional[date],
    finish: Optional[date],
    delta_days: int,
) -> Tuple[Optional[date], Optional[date]]:
    if delta_days == 0:
        return start, finish
    delta = timedelta(days=delta_days)
    new_start = start + delta if start else None
    new_finish = finish + delta if finish else None
    return new_start, new_finish
