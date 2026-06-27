"""Baseline Engine stub — Sprint 6."""
from __future__ import annotations

from app.services.engines.base import BaseProjectEngine, EngineValidation


class BaselineEngine(BaseProjectEngine):
    name = 'baseline'

    def validate(self, context: dict) -> EngineValidation:
        return EngineValidation(valid=False, errors=['Baseline engine not implemented (Sprint 6)'])

    def preview(self, context: dict):
        raise NotImplementedError('Baseline preview — Sprint 6')

    def execute(self, context: dict):
        raise NotImplementedError('Baseline execute — Sprint 6')
