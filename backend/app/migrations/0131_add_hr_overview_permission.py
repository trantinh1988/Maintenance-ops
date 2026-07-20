"""Thêm module hr_overview (Tổng quan Nhân sự) vào Role/User permissions."""

from django.db import migrations


def _should_grant_overview(role_code, perms):
    if role_code in ('admin', 'manager'):
        return True
    if role_code in ('office', 'sale', 'warehouse_keeper', 'technician', 'project_manager'):
        return False
    if not isinstance(perms, dict):
        return False
    return bool(
        (perms.get('hr_employees') or {}).get('view')
        or (perms.get('hr_attendance') or {}).get('view')
        or (perms.get('hr_schedule') or {}).get('view')
    )


def add_hr_overview(apps, schema_editor):
    Role = apps.get_model('app', 'Role')
    User = apps.get_model('app', 'User')

    for role in Role.objects.all().iterator():
        perms = dict(role.permissions or {}) if isinstance(role.permissions, dict) else {}
        perms['hr_overview'] = {
            'view': _should_grant_overview(role.code, perms),
        }
        role.permissions = perms
        role.save(update_fields=['permissions'])

    for user in User.objects.all().iterator():
        perms = dict(user.permissions or {}) if isinstance(user.permissions, dict) else {}
        if 'hr_overview' in perms:
            continue
        perms['hr_overview'] = {
            'view': _should_grant_overview(user.role, perms),
        }
        user.permissions = perms
        user.save(update_fields=['permissions'])


def remove_hr_overview(apps, schema_editor):
    Role = apps.get_model('app', 'Role')
    User = apps.get_model('app', 'User')

    for role in Role.objects.all().iterator():
        if not isinstance(role.permissions, dict):
            continue
        if 'hr_overview' not in role.permissions:
            continue
        perms = dict(role.permissions)
        perms.pop('hr_overview', None)
        role.permissions = perms
        role.save(update_fields=['permissions'])

    for user in User.objects.all().iterator():
        if not isinstance(user.permissions, dict):
            continue
        if 'hr_overview' not in user.permissions:
            continue
        perms = dict(user.permissions)
        perms.pop('hr_overview', None)
        user.permissions = perms
        user.save(update_fields=['permissions'])


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0130_add_maintenance_overview_permission'),
    ]

    operations = [
        migrations.RunPython(add_hr_overview, remove_hr_overview),
    ]
