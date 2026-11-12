"""
Project module access control for system roles (especially project_manager).
"""
from __future__ import annotations

from typing import Any, Optional

from rest_framework.exceptions import PermissionDenied

from app.constants import ErrorMessages, UserRole
from app.models import Project
from app.services.technician_work_access import filter_led_queryset, is_technician_role, led_user_ids

PROJECT_LOCKED_FOR_PM = ('accepted', 'closed')


def is_project_manager_role(user) -> bool:
    return getattr(user, 'role', None) == UserRole.PROJECT_MANAGER


def is_elevated_project_role(user) -> bool:
    """Admin bỏ qua mọi giới hạn dự án. Vai trò khác theo ma trận (ModuleWritePermission)
    và chỉ QL dự án / kỹ thuật viên bị giới hạn ở dự án của mình."""
    return getattr(user, 'role', None) == UserRole.ADMIN


def get_project_from_object(obj: Any) -> Optional[Project]:
    if obj is None:
        return None
    if isinstance(obj, Project):
        return obj
    project = getattr(obj, 'project', None)
    if project is not None:
        return project
    phase = getattr(obj, 'phase', None)
    if phase is not None and getattr(phase, 'project', None) is not None:
        return phase.project
    task = getattr(obj, 'task', None)
    if task is not None and getattr(task, 'project', None) is not None:
        return task.project
    return None


def filter_projects_queryset_for_user(queryset, user):
    """Lọc danh sách dự án — QL dự án / kỹ thuật viên chỉ thấy dự án mình phụ trách
    (Phụ trách dự án là tài khoản của họ hoặc hồ sơ nhân viên tài khoản đó trỏ tới)."""
    if not user or not user.is_authenticated:
        return queryset.none()
    if is_elevated_project_role(user):
        return queryset
    if is_project_manager_role(user):
        return queryset.filter(project_manager_id__in=led_user_ids(user))
    return filter_led_queryset(queryset, user, 'project_manager_id')


def is_project_lead(user, project: Project) -> bool:
    """Người dùng là Phụ trách dự án (tính cả tài khoản ↔ hồ sơ nhân viên đã liên kết)."""
    if not user or project is None or not project.project_manager_id:
        return False
    return project.project_manager_id in led_user_ids(user)


def can_view_project(user, project: Project) -> bool:
    if not user or not user.is_authenticated or project is None:
        return False
    if is_elevated_project_role(user):
        return True
    if is_project_manager_role(user) or is_technician_role(user):
        return is_project_lead(user, project)
    return True


def can_edit_project(user, project: Project) -> bool:
    if not user or not user.is_authenticated or project is None:
        return False
    if is_elevated_project_role(user):
        return True
    if is_project_manager_role(user):
        # Đã nghiệm thu / đóng: QL dự án chỉ xem (khớp FE resolveProjectAccess)
        if project.status in PROJECT_LOCKED_FOR_PM:
            return False
        return is_project_lead(user, project)
    if is_technician_role(user):
        return is_project_lead(user, project)
    return True


def can_delete_project(user, project: Project) -> bool:
    if not user or not user.is_authenticated or project is None:
        return False
    if is_project_manager_role(user):
        return False
    if is_technician_role(user):
        return project.project_manager_id in led_user_ids(user)
    if is_elevated_project_role(user):
        return True
    return True


def can_create_project(user) -> bool:
    return bool(user and user.is_authenticated)


def ensure_can_view_project(user, project: Project) -> None:
    if not can_view_project(user, project):
        raise PermissionDenied(ErrorMessages.PERMISSION_DENIED)


def ensure_can_edit_project(user, project: Project) -> None:
    if not can_edit_project(user, project):
        raise PermissionDenied(ErrorMessages.PERMISSION_DENIED)


def ensure_can_delete_project(user, project: Project) -> None:
    if not can_delete_project(user, project):
        raise PermissionDenied(ErrorMessages.PERMISSION_DENIED)


def ensure_can_create_project(user) -> None:
    if not can_create_project(user):
        raise PermissionDenied(ErrorMessages.PERMISSION_DENIED)


def resolve_project_for_write(*, instance=None, validated_data=None) -> Optional[Project]:
    if instance is not None:
        project = get_project_from_object(instance)
        if project is not None:
            return project
    if validated_data:
        project = validated_data.get('project')
        if project is not None:
            return project
        phase = validated_data.get('phase')
        if phase is not None:
            return phase.project
        item = validated_data.get('item')
        if item is not None and getattr(item, 'phase', None) is not None:
            return item.phase.project
        task = validated_data.get('task')
        if task is not None:
            return task.project
    return None


def project_manager_default_permissions() -> dict:
    modules = (
        'dashboard', 'projects', 'buildings', 'equipment', 'maintenance',
        'incidents', 'assignments', 'reports', 'users_admin', 'users_employee',
    )
    perms = {key: {'view': False, 'create': False, 'edit': False, 'delete': False} for key in modules}
    perms['projects'] = {'view': True, 'create': True, 'edit': True, 'delete': False}
    perms['dashboard'] = {'view': False}
    perms['reports'] = {'view': False}
    return perms
