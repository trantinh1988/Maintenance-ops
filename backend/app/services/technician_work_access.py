"""
Kỹ thuật viên chỉ thấy công việc liên quan đến mình.

Bảo trì gồm người phụ trách và người được phân công.
Sửa chữa gồm người phụ trách, người xử lý và lịch theo ngày.
Sự cố, Hạng mục nhỏ và Dự án theo người phụ trách / quản lý dự án.
Tài khoản đăng nhập và hồ sơ nhân viên đã liên kết (User.staff_profile) là cùng một người.
"""
from __future__ import annotations

from app.constants import UserRole


def is_technician_role(user) -> bool:
    return getattr(user, 'role', None) == UserRole.TECHNICIAN


def led_user_ids(user):
    from app.services.staff_task_service import task_subject_ids
    return list(task_subject_ids(user))


def filter_led_queryset(queryset, user, field='leader_id'):
    if not user or not getattr(user, 'is_authenticated', False):
        return queryset.none()
    if not is_technician_role(user):
        return queryset
    return queryset.filter(**{f'{field}__in': led_user_ids(user)})


def filter_repairs_queryset_for_user(queryset, user):
    """Sửa chữa: người phụ trách, người xử lý, hoặc lịch theo ngày."""
    from django.db.models import Q

    if not user or not getattr(user, 'is_authenticated', False):
        return queryset.none()
    if not is_technician_role(user):
        return queryset
    ids = led_user_ids(user)
    assigned = Q()
    for uid in ids:
        assigned |= Q(assigned_to_ids__contains=uid)
        assigned |= Q(assigned_to_ids__contains=str(uid))
    return queryset.filter(
        Q(leader_id__in=ids)
        | assigned
        | Q(daily_staffing__user_id__in=ids)
    ).distinct()


def filter_maintenance_queryset_for_user(queryset, user):
    """Bảo trì: người phụ trách, nhân viên được phân công, hoặc lịch theo ngày."""
    from django.db.models import Q

    if not user or not getattr(user, 'is_authenticated', False):
        return queryset.none()
    if not is_technician_role(user):
        return queryset
    ids = led_user_ids(user)
    return queryset.filter(
        Q(leader_id__in=ids)
        | Q(assignments__user_id__in=ids)
        | Q(daily_staffing__user_id__in=ids)
    ).distinct()


def filter_personnel_tasks_for_user(queryset, user):
    """Sự cố trên PersonnelTask vẫn theo người phụ trách. Bảo trì gồm cả phân công."""
    from django.db.models import Q

    if not user or not getattr(user, 'is_authenticated', False):
        return queryset.none()
    if not is_technician_role(user):
        return queryset
    ids = led_user_ids(user)
    return queryset.filter(
        Q(leader_id__in=ids)
        | Q(work_type='maintenance', assignments__user_id__in=ids)
        | Q(work_type='maintenance', daily_staffing__user_id__in=ids)
    ).distinct()


def pin_technician_leader(data, user, field='leader'):
    """Ghi người phụ trách = chính tài khoản đang đăng nhập."""
    if isinstance(data, dict) and is_technician_role(user):
        data[field] = user.id
    return data
