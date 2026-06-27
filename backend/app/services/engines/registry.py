"""Engine registry — extensible entry point for orchestrator and future modules."""
from __future__ import annotations

from typing import Dict, Type

from app.services.engines.base import BaseProjectEngine
from app.services.engines.progress_engine import ProgressEngine
from app.services.engines.schedule_engine_adapter import ScheduleEngineAdapter

_ENGINE_TYPES: Dict[str, Type[BaseProjectEngine]] = {
    'schedule': ScheduleEngineAdapter,
    'progress': ProgressEngine,
}


def get_engine(name: str) -> BaseProjectEngine:
    cls = _ENGINE_TYPES.get(name)
    if cls is None:
        raise KeyError(f'Unknown engine: {name}')
    return cls()


def list_engines() -> list[str]:
    return sorted(_ENGINE_TYPES.keys())
