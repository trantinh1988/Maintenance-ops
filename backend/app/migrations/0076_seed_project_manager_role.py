from django.db import migrations


def seed_project_manager_role(apps, schema_editor):
    Role = apps.get_model('app', 'Role')
    permissions = {
        'dashboard': {'view': False},
        'projects': {'view': True, 'create': True, 'edit': True, 'delete': False},
        'buildings': {'view': False, 'create': False, 'edit': False, 'delete': False},
        'equipment': {'view': False, 'create': False, 'edit': False, 'delete': False},
        'maintenance': {'view': False, 'create': False, 'edit': False, 'delete': False},
        'incidents': {'view': False, 'create': False, 'edit': False, 'delete': False},
        'assignments': {'view': False, 'create': False, 'edit': False, 'delete': False},
        'reports': {'view': False},
        'users_admin': {'view': False, 'create': False, 'edit': False, 'delete': False},
        'users_employee': {'view': False, 'create': False, 'edit': False, 'delete': False},
    }
    Role.objects.update_or_create(
        code='project_manager',
        defaults={
            'name': 'Quản lý dự án',
            'description': 'Chỉ truy cập Quản lý Dự Án; sửa dự án được giao quản lý, xem read-only dự án khác',
            'permissions': permissions,
            'status': 'active',
        },
    )


def unseed_project_manager_role(apps, schema_editor):
    Role = apps.get_model('app', 'Role')
    Role.objects.filter(code='project_manager').delete()


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0075_projectassignment_participation_dates'),
    ]

    operations = [
        migrations.RunPython(seed_project_manager_role, unseed_project_manager_role),
    ]
