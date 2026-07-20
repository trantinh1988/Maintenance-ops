"""Thêm module maintenance_overview (Tổng quan Quản lý bảo trì) vào Role/User permissions."""

from django.db import migrations


def _should_grant_overview(role_code, perms):
    if role_code in ('admin', 'manager', 'office', 'sale'):
        return True
    if role_code in ('warehouse_keeper', 'technician', 'project_manager'):
        return False
    if not isinstance(perms, dict):
        return False
    return bool(
        (perms.get('buildings') or {}).get('view')
        or (perms.get('maintenance_plans') or {}).get('view')
    )


def add_maintenance_overview(apps, schema_editor):
    Role = apps.get_model('app', 'Role')
    User = apps.get_model('app', 'User')

    for role in Role.objects.all().iterator():
        perms = dict(role.permissions or {}) if isinstance(role.permissions, dict) else {}
        perms['maintenance_overview'] = {
            'view': _should_grant_overview(role.code, perms),
        }
        role.permissions = perms
        role.save(update_fields=['permissions'])

    for user in User.objects.all().iterator():
        perms = dict(user.permissions or {}) if isinstance(user.permissions, dict) else {}
        if 'maintenance_overview' in perms:
            continue
        perms['maintenance_overview'] = {
            'view': _should_grant_overview(user.role, perms),
        }
        user.permissions = perms
        user.save(update_fields=['permissions'])


def remove_maintenance_overview(apps, schema_editor):
    Role = apps.get_model('app', 'Role')
    User = apps.get_model('app', 'User')

    for role in Role.objects.all().iterator():
        if not isinstance(role.permissions, dict):
            continue
        if 'maintenance_overview' not in role.permissions:
            continue
        perms = dict(role.permissions)
        perms.pop('maintenance_overview', None)
        role.permissions = perms
        role.save(update_fields=['permissions'])

    for user in User.objects.all().iterator():
        if not isinstance(user.permissions, dict):
            continue
        if 'maintenance_overview' not in user.permissions:
            continue
        perms = dict(user.permissions)
        perms.pop('maintenance_overview', None)
        user.permissions = perms
        user.save(update_fields=['permissions'])


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0129_equipment_personal_checkout'),
    ]

    operations = [
        migrations.RunPython(add_maintenance_overview, remove_maintenance_overview),
    ]
