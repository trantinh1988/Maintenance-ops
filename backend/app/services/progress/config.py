"""Progress rollup strategy configuration (Sprint 3 — single source of truth)."""
from __future__ import annotations

import json
import os
from typing import List

# Default chain: manual weight first when every sibling has weight > 0,
# then effort, duration, simple average.
DEFAULT_STRATEGY_ORDER = (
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

STRATEGY_DESCRIPTIONS = {
    'manual_weight': 'Trọng số % thủ công — chỉ khi mọi con đều có weight > 0',
    'planned_effort': 'Giờ công kế hoạch (planned_effort)',
    'duration': 'Số ngày (duration_days)',
    'earned_value': 'Trọng số kiểu Earned Value (BAC/effort)',
    'average': 'Trung bình đơn giản',
}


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


def describe_strategy_order(rollup_strategy: str = 'default') -> List[dict]:
    order = resolve_strategy_order(rollup_strategy)
    return [
        {
            'key': key,
            'description': STRATEGY_DESCRIPTIONS.get(key, key),
        }
        for key in order
    ]
