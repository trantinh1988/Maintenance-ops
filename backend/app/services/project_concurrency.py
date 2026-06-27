"""Optimistic concurrency control for project mutations."""
from __future__ import annotations

from typing import Optional

from django.db.models import F

from app.models import Project


class ProjectVersionConflictError(Exception):
    """Raised when client expected_version does not match server version."""

    def __init__(self, current_version: int):
        self.current_version = current_version
        super().__init__(
            f'Dự án đã được cập nhật (phiên bản hiện tại: {current_version}). '
            'Vui lòng tải lại dữ liệu.'
        )


def get_project_version(project_id: int) -> int:
    return Project.objects.values_list('version', flat=True).get(pk=project_id)


def assert_project_version(
    project: Project,
    expected_version: Optional[int],
    *,
    lock: bool = False,
) -> None:
    """
    Verify optimistic lock. When lock=True, caller must be inside transaction.atomic
    and project row should already be selected with select_for_update().
    """
    if expected_version is None:
        return
    current = project.version
    if int(expected_version) != int(current):
        raise ProjectVersionConflictError(current)


def bump_project_version(project_id: int) -> int:
    Project.objects.filter(pk=project_id).update(version=F('version') + 1)
    return get_project_version(project_id)
