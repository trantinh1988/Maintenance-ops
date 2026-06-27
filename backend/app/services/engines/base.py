"""Standard interface for PM engines (Schedule, Progress, Baseline, Report...)."""
from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any, List


@dataclass
class EngineValidation:
    valid: bool
    errors: List[str] = field(default_factory=list)
    warnings: List[str] = field(default_factory=list)

    def to_dict(self) -> dict:
        return {
            'valid': self.valid,
            'errors': self.errors,
            'warnings': self.warnings,
        }


class BaseProjectEngine(ABC):
    """Common contract: validate → preview → execute."""

    name: str

    @abstractmethod
    def validate(self, context: dict) -> EngineValidation:
        ...

    @abstractmethod
    def preview(self, context: dict) -> Any:
        ...

    @abstractmethod
    def execute(self, context: dict) -> Any:
        ...
