"""Progress rollup strategy configuration."""
from __future__ import annotations

import json
import os
from typing import List

DEFAULT_STRATEGY_ORDER = (
    # Manual weight ("Trọng số %") takes priority when fully entered, so the
    # user-controlled weighting drives the rollup above auto-heuristics.
    'manual_weight',
    'planned_effort',
    'duration',
    'average',
)

EARNED_VALUE_STRATEGY_ORDER = (
    'earned_value',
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
    if rollup_strategy == 'earned_value':
        return list(EARNED_VALUE_STRATEGY_ORDER)
    return list(DEFAULT_STRATEGY_ORDER)
