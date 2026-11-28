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


def scope_to_visible_projects(queryset, user, project_lookup):
    """
    Chỉ giữ bản ghi thuộc dự án người dùng được xem (cùng luật danh sách Dự án):
    QL dự án chỉ thấy dự án mình quản lý. Vai trò không bị giới hạn thì trả nguyên queryset.
    """
    from app.models import Project
    from app.services.project_access import filter_projects_queryset_for_user, is_elevated_project_role

    if not user or not getattr(user, 'is_authenticated', False):
        return queryset.none()
    if is_elevated_project_role(user):
        return queryset
    if not (is_project_manager_role(user) or is_technician_role(user)):
        return queryset
    visible = filter_projects_queryset_for_user(Project.objects.all(), user).values('id')
    return queryset.filter(**{f'{project_lookup}__in': visible})


class ProjectRelatedAccessMixin:
    """
    Mixin for viewsets whose objects belong to a Project.
    `project_lookup`: đường từ bản ghi tới dự án (vd. 'phase__project') để lọc phần xem.
    """

    project_lookup = 'project'

    def get_queryset(self):
        return scope_to_visible_projects(super().get_queryset(), self.request.user, self.project_lookup)

    def perform_create(self, serializer):
        project = resolve_project_for_write(validated_data=serializer.validated_data)
        if project is not None:
            ensure_can_edit_project(self.request.user, project)
        return super().perform_create(serializer)

    def perform_update(self, serializer):
        # Kiểm dự án hiện tại VÀ dự án mới khi PATCH chuyển bản ghi sang dự án / công việc khác
        current = resolve_project_for_write(instance=serializer.instance)
        target = resolve_project_for_write(validated_data=serializer.validated_data)
        for project in {p for p in (current, target) if p is not None}:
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
