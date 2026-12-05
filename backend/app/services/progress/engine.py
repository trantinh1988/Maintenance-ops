"""Progress rollup engine entrypoint."""
from __future__ import annotations

from typing import Mapping, Sequence

from app.services.progress.config import resolve_strategy_order
from app.services.progress.strategies import rollup_with_strategies


def rollup_progress(
    children: Sequence[Mapping],
    *,
    exclude_virtual: bool = True,
    rollup_strategy: str = 'default',
    value_key: str = 'progress',
) -> int:
    order = resolve_strategy_order(rollup_strategy)
    return rollup_with_strategies(
        children,
        exclude_virtual=exclude_virtual,
        strategy_order=order,
        value_key=value_key,
    )
