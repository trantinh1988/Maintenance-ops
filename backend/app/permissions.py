"""
Custom Permission Classes
"""
import os
from rest_framework import permissions


class IsAdminUser(permissions.BasePermission):
    """
    Permission class để kiểm tra user có phải admin không
    """
    def has_permission(self, request, view):
        return (
            request.user and
            request.user.is_authenticated and
            request.user.role == 'admin'
        )


class IsAdminOrReadOnly(permissions.BasePermission):
    """
    Permission class: Admin có quyền đầy đủ, user khác chỉ đọc
    """
    def has_permission(self, request, view):
        if request.method in permissions.SAFE_METHODS:
            return request.user and request.user.is_authenticated
        return (
            request.user and
            request.user.is_authenticated and
            request.user.role == 'admin'
        )


class IsAdminOrReadOnlyWithTaskService(permissions.BasePermission):
    """
    Allow Task service (internal) to call read endpoints without JWT.
    Header: X-Task-Service-Secret == TASK_SERVICE_DJANGO_INTERNAL_SECRET (env).
    """

    def has_permission(self, request, view):
        expected = (os.getenv("TASK_SERVICE_DJANGO_INTERNAL_SECRET") or "").strip()
        got = (request.headers.get("X-Task-Service-Secret") or "").strip()
        if expected and got and got == expected:
            return True
        return IsAdminOrReadOnly().has_permission(request, view)


class IsAdminOrManager(permissions.BasePermission):
    """
    Permission class: Admin và Manager có quyền đầy đủ
    """
    def has_permission(self, request, view):
        return (
            request.user and
            request.user.is_authenticated and
            request.user.role in ['admin', 'manager']
        )


class IsAdminOrManagerOrReadOnly(permissions.BasePermission):
    """
    Permission class: Admin và Manager có quyền đầy đủ, user khác chỉ đọc
    """
    def has_permission(self, request, view):
        if request.method in permissions.SAFE_METHODS:
            return request.user and request.user.is_authenticated
        return (
            request.user and
            request.user.is_authenticated and
            request.user.role in ['admin', 'manager']
        )
