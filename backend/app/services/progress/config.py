"""Progress rollup strategy configuration."""
from __future__ import annotations

import json
import os
from typing import List

DEFAULT_STRATEGY_ORDER = (
    'planned_effort',
    'duration',
    'manual_weight',
    'average',
)


def resolve_strategy_order(rollup_strategy: str = 'default') -> List[str]:
    """Resolve strategy chain from project config or env override."""
    env_raw = os.environ.get('PM_ROLLUP_PRIORITY')
    if env_raw:
        try:
            parsed = json.loads(env_raw)
            if isinstance(parsed, list) and parsed:
                return [str(x) for x in parsed]
        except (json.JSONDecodeError, TypeError):
            pass
    if rollup_strategy and rollup_strategy != 'default':
        # Future: load from DB config table
        pass
    return list(DEFAULT_STRATEGY_ORDER)
