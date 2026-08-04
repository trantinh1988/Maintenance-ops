"""Recalculate execution policy — sync for small projects, async-ready for large ones."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Literal, Optional

from django.conf import settings

from app.models import ProjectTask
from app.services.project_rollup import RollupResult, recalculate_project


@dataclass
class RecalcExecutionPlan:
    mode: Literal['sync', 'async']
    task_count: int
    reason: str


@dataclass
class RecalcExecutionResult:
    mode: Literal['sync', 'async', 'async_pending']
    result: Optional[RollupResult] = None
    job_id: Optional[str] = None
    message: Optional[str] = None

    def to_dict(self) -> dict:
        data = {'mode': self.mode}
        if self.job_id:
            data['job_id'] = self.job_id
        if self.message:
            data['message'] = self.message
        if self.result:
            data['rollup'] = {
                'overall_progress': self.result.overall_progress,
                'planned_progress': self.result.planned_progress,
                'variance_percent': self.result.variance_percent,
                'spi': self.result.spi,
            }
        return data


class RecalculateExecutor:
    """
    Small projects: synchronous recalculate (default, used inside orchestrator transaction).
    Large projects: async path reserved for Celery — not wired yet.
    """

    @staticmethod
    def task_count(project_id: int) -> int:
        return ProjectTask.objects.filter(project_id=project_id).count()

    @classmethod
    def plan(cls, project_id: int) -> RecalcExecutionPlan:
        count = cls.task_count(project_id)
        threshold = getattr(settings, 'PM_RECALC_SYNC_MAX_TASKS', 500)
        if count <= threshold:
            return RecalcExecutionPlan(
                mode='sync',
                task_count=count,
                reason=f'task_count {count} <= threshold {threshold}',
            )
        return RecalcExecutionPlan(
            mode='async',
            task_count=count,
            reason=f'task_count {count} > threshold {threshold}',
        )

    @classmethod
    def execute_sync(cls, project_id: int, seed_task_id: int | None = None) -> RecalcExecutionResult:
        result = recalculate_project(project_id, seed_task_id=seed_task_id)
        return RecalcExecutionResult(mode='sync', result=result)

    @classmethod
    def enqueue_async(cls, project_id: int) -> RecalcExecutionResult:
        backend = getattr(settings, 'PM_RECALC_ASYNC_BACKEND', 'none')
        if backend == 'celery':
            # Placeholder — wire Celery task in future sprint
            return RecalcExecutionResult(
                mode='async_pending',
                job_id=None,
                message='Celery backend configured but task not implemented yet',
            )
        return RecalcExecutionResult(
            mode='async_pending',
            job_id=None,
            message='Async recalculate not enabled (PM_RECALC_ASYNC_BACKEND=none)',
        )

    @classmethod
    def execute_for_apply(cls, project_id: int) -> RecalcExecutionResult:
        """
        Always synchronous inside schedule-apply transaction to guarantee atomicity.
        Returns async_recommended flag when project would prefer queue in future.
        """
        plan = cls.plan(project_id)
        sync_result = cls.execute_sync(project_id)
        if plan.mode == 'async':
            sync_result.message = (
                f'Large project ({plan.task_count} tasks): async recalc recommended; '
                'ran synchronously to preserve transaction integrity.'
            )
        return sync_result

    @classmethod
    def execute_standalone(cls, project_id: int) -> RecalcExecutionResult:
        """Used by POST /recalculate/ — may enqueue for large projects when Celery is ready."""
        plan = cls.plan(project_id)
        if plan.mode == 'sync':
            return cls.execute_sync(project_id)
        async_result = cls.enqueue_async(project_id)
        if async_result.mode == 'async_pending' and async_result.job_id is None:
            return cls.execute_sync(project_id)
        return async_result
