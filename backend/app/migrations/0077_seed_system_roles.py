from django.db import migrations


def _full_permissions():
    modules = (
        'dashboard', 'projects', 'buildings', 'equipment', 'maintenance',
        'incidents', 'assignments', 'reports', 'users_admin', 'users_employee',
    )
    perms = {}
    for mod in modules:
        if mod in ('dashboard', 'reports'):
            perms[mod] = {'view': True}
        else:
            perms[mod] = {'view': True, 'create': True, 'edit': True, 'delete': True}
    return perms


def _project_manager_permissions():
    perms = _full_permissions()
    for mod in perms:
        if mod == 'projects':
            perms[mod] = {'view': True, 'create': True, 'edit': True, 'delete': False}
        elif mod in ('dashboard', 'reports'):
            perms[mod] = {'view': False}
        else:
            perms[mod] = {k: False for k in perms[mod]}
    return perms


def _technician_permissions():
    modules = (
        'dashboard', 'projects', 'buildings', 'equipment', 'maintenance',
        'incidents', 'assignments', 'reports', 'users_admin', 'users_employee',
    )
    perms = {}
    for mod in modules:
        if mod in ('dashboard', 'reports'):
            perms[mod] = {'view': False}
        else:
            perms[mod] = {'view': False, 'create': False, 'edit': False, 'delete': False}
    return perms


def seed_system_roles(apps, schema_editor):
    Role = apps.get_model('app', 'Role')

    Role.objects.update_or_create(
        code='admin',
        defaults={
            'name': 'Quản trị viên',
            'description': 'Quyền quản trị cao nhất — full quyền hệ thống',
            'permissions': _full_permissions(),
            'status': 'active',
        },
    )
    Role.objects.update_or_create(
        code='manager',
        defaults={
            'name': 'Quản lý',
            'description': 'Quyền quản lý và phân công công việc — full quyền hệ thống',
            'permissions': _full_permissions(),
            'status': 'active',
        },
    )
    Role.objects.update_or_create(
        code='technician',
        defaults={
            'name': 'Kỹ thuật viên',
            'description': 'Quyền thực hiện công việc bảo trì',
            'permissions': _technician_permissions(),
            'status': 'active',
        },
    )
    Role.objects.update_or_create(
        code='project_manager',
        defaults={
            'name': 'Quản lý dự án',
            'description': 'Chỉ truy cập Quản lý Dự Án; sửa dự án được giao quản lý, xem read-only dự án khác',
            'permissions': _project_manager_permissions(),
            'status': 'active',
        },
    )


def unseed_system_roles(apps, schema_editor):
    Role = apps.get_model('app', 'Role')
    Role.objects.filter(code__in=['admin', 'manager', 'technician', 'project_manager']).delete()


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0076_seed_project_manager_role'),
    ]

    operations = [
        migrations.RunPython(seed_system_roles, unseed_system_roles),
    ]
