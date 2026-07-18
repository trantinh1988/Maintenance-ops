"""Thêm module incidents_repairs_overview (Tổng quan Sự cố - Sửa chữa) vào Role/User permissions."""

from django.db import migrations


def _should_grant_overview(role_code, perms):
    if role_code in ('admin', 'manager', 'office', 'sale'):
        return True
    if role_code in ('warehouse_keeper', 'technician', 'project_manager'):
        return False
    if not isinstance(perms, dict):
        return False
    return bool(
        (perms.get('incidents') or {}).get('view')
        or (perms.get('repairs') or {}).get('view')
        or (perms.get('repairs_revenue') or {}).get('view')
    )


def add_incidents_repairs_overview(apps, schema_editor):
    Role = apps.get_model('app', 'Role')
    User = apps.get_model('app', 'User')

    for role in Role.objects.all().iterator():
        perms = dict(role.permissions or {}) if isinstance(role.permissions, dict) else {}
        perms['incidents_repairs_overview'] = {
            'view': _should_grant_overview(role.code, perms),
        }
        role.permissions = perms
        role.save(update_fields=['permissions'])

    for user in User.objects.all().iterator():
        perms = dict(user.permissions or {}) if isinstance(user.permissions, dict) else {}
        if 'incidents_repairs_overview' in perms:
            continue
        perms['incidents_repairs_overview'] = {
            'view': _should_grant_overview(user.role, perms),
        }
        user.permissions = perms
        user.save(update_fields=['permissions'])


def remove_incidents_repairs_overview(apps, schema_editor):
    Role = apps.get_model('app', 'Role')
    User = apps.get_model('app', 'User')

    for role in Role.objects.all().iterator():
        if not isinstance(role.permissions, dict):
            continue
        if 'incidents_repairs_overview' not in role.permissions:
            continue
        perms = dict(role.permissions)
        perms.pop('incidents_repairs_overview', None)
        role.permissions = perms
        role.save(update_fields=['permissions'])

    for user in User.objects.all().iterator():
        if not isinstance(user.permissions, dict):
            continue
        if 'incidents_repairs_overview' not in user.permissions:
            continue
        perms = dict(user.permissions)
        perms.pop('incidents_repairs_overview', None)
        user.permissions = perms
        user.save(update_fields=['permissions'])


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0127_project_manager_construction_work_access'),
    ]

    operations = [
        migrations.RunPython(add_incidents_repairs_overview, remove_incidents_repairs_overview),
    ]
