"""
DRF mixins — enforce project-scoped write access.
"""
from functools import wraps

from app.services.project_access import (
    ensure_can_delete_project,
    ensure_can_edit_project,
    get_project_from_object,
    is_project_manager_role,
    resolve_project_for_write,
)
from app.services.technician_work_access import is_technician_role


def project_edit_required(view_func):
    """Decorator for ProjectViewSet @action methods that mutate project data."""

    @wraps(view_func)
    def wrapper(self, request, *args, **kwargs):
        project = self.get_object()
        ensure_can_edit_project(request.user, project)
        return view_func(self, request, *args, **kwargs)

    return wrapper


class ProjectRelatedAccessMixin:
    """Mixin for viewsets whose objects belong to a Project."""

    def perform_create(self, serializer):
        project = resolve_project_for_write(validated_data=serializer.validated_data)
        if project is not None:
            ensure_can_edit_project(self.request.user, project)
        return super().perform_create(serializer)

    def perform_update(self, serializer):
        project = resolve_project_for_write(
            instance=serializer.instance,
            validated_data=serializer.validated_data,
        )
        if project is not None:
            ensure_can_edit_project(self.request.user, project)
        return super().perform_update(serializer)

    def perform_destroy(self, instance):
        project = get_project_from_object(instance)
        if project is not None:
            ensure_can_edit_project(self.request.user, project)
        return super().perform_destroy(instance)


class ProjectViewSetAccessMixin:
    """Mixin for ProjectViewSet create/update/delete."""

    def perform_create(self, serializer):
        user = self.request.user
        if is_project_manager_role(user) or is_technician_role(user):
            serializer.save(created_by=user, project_manager=user)
        else:
            serializer.save(created_by=user)

    def perform_update(self, serializer):
        ensure_can_edit_project(self.request.user, serializer.instance)
        if is_project_manager_role(self.request.user) or is_technician_role(self.request.user):
            serializer.save(project_manager=self.request.user)
        else:
            serializer.save()

    def perform_destroy(self, instance):
        ensure_can_delete_project(self.request.user, instance)
        super().perform_destroy(instance)
