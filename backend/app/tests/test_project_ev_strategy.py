"""Tests for earned_value rollup strategy (Sprint 7)."""
from django.test import TestCase

from app.services.progress.config import resolve_strategy_order
from app.services.progress.strategies import rollup_with_strategies


class EarnedValueStrategyTests(TestCase):
    def test_earned_value_strategy_order(self):
        order = resolve_strategy_order('earned_value')
        self.assertEqual(order[0], 'earned_value')

    def test_effort_weighted_rollup(self):
        children = [
            {'progress_percent': 100, 'planned_effort': 80},
            {'progress_percent': 0, 'planned_effort': 20},
        ]
        result = rollup_with_strategies(children, strategy_order=['earned_value'])
        self.assertEqual(result, 80)
