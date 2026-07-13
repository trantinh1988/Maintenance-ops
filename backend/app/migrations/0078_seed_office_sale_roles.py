from django.db import migrations

MODULES = (
    'dashboard', 'projects', 'buildings', 'equipment', 'maintenance',
    'incidents', 'assignments', 'reports', 'users_admin', 'users_employee',
)


def _build_perms(enabled_set):
    perms = {}
    for mod in MODULES:
        if mod in ('dashboard', 'reports'):
            perms[mod] = {'view': f'{mod}:view' in enabled_set}
        else:
            perms[mod] = {
                'view': f'{mod}:view' in enabled_set,
                'create': f'{mod}:create' in enabled_set,
                'edit': f'{mod}:edit' in enabled_set,
                'delete': f'{mod}:delete' in enabled_set,
            }
    return perms


def _office_permissions():
    """View-only on all modules except user management."""
    enabled = {f'{mod}:view' for mod in MODULES if mod not in ('users_admin', 'users_employee')}
    return _build_perms(enabled)


def _sale_permissions():
    """View-only on all modules + create/edit on projects; no user management."""
    enabled = {f'{mod}:view' for mod in MODULES if mod not in ('users_admin', 'users_employee')}
    enabled.add('projects:create')
    enabled.add('projects:edit')
    return _build_perms(enabled)


def seed_office_sale_roles(apps, schema_editor):
    Role = apps.get_model('app', 'Role')

    Role.objects.update_or_create(
        code='office',
        defaults={
            'name': 'Văn phòng',
            'description': 'Chỉ xem thông tin, không chỉnh sửa hay xóa dữ liệu',
            'permissions': _office_permissions(),
            'status': 'active',
        },
    )
    Role.objects.update_or_create(
        code='sale',
        defaults={
            'name': 'Kinh doanh',
            'description': 'Xem toàn bộ, tạo và chỉnh sửa dự án; không xóa',
            'permissions': _sale_permissions(),
            'status': 'active',
        },
    )


def unseed_office_sale_roles(apps, schema_editor):
    Role = apps.get_model('app', 'Role')
    Role.objects.filter(code__in=['office', 'sale']).delete()


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0077_seed_system_roles'),
    ]

    operations = [
        migrations.RunPython(seed_office_sale_roles, unseed_office_sale_roles),
    ]
