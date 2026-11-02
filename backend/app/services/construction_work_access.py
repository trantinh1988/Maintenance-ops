"""
Hạng mục nhỏ (ConstructionWork) access — project_manager scoped by leader.
"""
from __future__ import annotations

from rest_framework.exceptions import PermissionDenied

from app.constants import ErrorMessages
from app.models import ConstructionWork
from app.services.project_access import is_elevated_project_role, is_project_manager_role
from app.services.technician_work_access import filter_led_queryset, is_technician_role, led_user_ids


def filter_construction_works_queryset_for_user(queryset, user):
    """project_manager chỉ thấy hạng mục mình (tài khoản hoặc hồ sơ nhân viên) là Người phụ trách."""
    if not user or not user.is_authenticated:
        return queryset.none()
    if is_elevated_project_role(user):
        return queryset
    if is_project_manager_role(user):
        return queryset.filter(leader_id__in=led_user_ids(user))
    return filter_led_queryset(queryset, user, 'leader_id')


def can_view_construction_work(user, work: ConstructionWork) -> bool:
    if not user or not user.is_authenticated or work is None:
        return False
    if is_elevated_project_role(user):
        return True
    if is_project_manager_role(user):
        return work.leader_id in led_user_ids(user)
    if is_technician_role(user):
        return work.leader_id in led_user_ids(user)
    return True


def can_edit_construction_work(user, work: ConstructionWork) -> bool:
    if not user or not user.is_authenticated or work is None:
        return False
    if is_elevated_project_role(user):
        return True
    if is_project_manager_role(user):
        # Sau khi xác nhận hoàn thành, QL dự án không còn quyền chỉnh sửa
        if work.status == 'completed':
            return False
        return work.leader_id in led_user_ids(user)
    if is_technician_role(user):
        return work.leader_id in led_user_ids(user)
    return True


def can_delete_construction_work(user, work: ConstructionWork) -> bool:
    if not user or not user.is_authenticated or work is None:
        return False
    if is_project_manager_role(user):
        return False
    if is_technician_role(user):
        return work.leader_id in led_user_ids(user)
    if is_elevated_project_role(user):
        return True
    return True


def ensure_can_view_construction_work(user, work: ConstructionWork) -> None:
    if not can_view_construction_work(user, work):
        raise PermissionDenied(ErrorMessages.PERMISSION_DENIED)


def ensure_can_edit_construction_work(user, work: ConstructionWork) -> None:
    if not can_edit_construction_work(user, work):
        raise PermissionDenied(ErrorMessages.PERMISSION_DENIED)


def ensure_can_delete_construction_work(user, work: ConstructionWork) -> None:
    if not can_delete_construction_work(user, work):
        raise PermissionDenied(ErrorMessages.PERMISSION_DENIED)


def can_modify_completed_construction_work(user) -> bool:
    """
    Hạng mục đã Hoàn thành chỉ người có quyền Xóa (hoặc admin) được sửa / mở lại /
    chuyển bảo hành — khớp FE (`lockCompleted` trong useConstructionWork).
    """
    if not user or not user.is_authenticated:
        return False
    if is_elevated_project_role(user):
        return True
    if is_project_manager_role(user):
        return False
    from app.permissions import user_has_module_action

    return user_has_module_action(user, 'assignments_construction', 'delete')


def ensure_can_modify_completed_construction_work(user, work: ConstructionWork) -> None:
    if work is not None and work.status == 'completed' and not can_modify_completed_construction_work(user):
        raise PermissionDenied('Hạng mục đã hoàn thành — không thể chỉnh sửa')
