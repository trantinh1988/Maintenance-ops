"""Thêm module construction_overview (Tổng quan Quản lý công trình) vào Role/User permissions."""

from django.db import migrations


def _should_grant_overview(role_code, perms):
    if role_code in ('admin', 'manager', 'project_manager', 'office', 'sale'):
        return True
    if not isinstance(perms, dict):
        return False
    return bool(
        (perms.get('projects') or {}).get('view')
        or (perms.get('assignments_construction') or {}).get('view')
    )


def add_construction_overview(apps, schema_editor):
    Role = apps.get_model('app', 'Role')
    User = apps.get_model('app', 'User')

    for role in Role.objects.all().iterator():
        perms = dict(role.permissions or {}) if isinstance(role.permissions, dict) else {}
        perms['construction_overview'] = {
            'view': _should_grant_overview(role.code, perms),
        }
        role.permissions = perms
        role.save(update_fields=['permissions'])

    for user in User.objects.all().iterator():
        perms = dict(user.permissions or {}) if isinstance(user.permissions, dict) else {}
        if 'construction_overview' in perms:
            continue
        perms['construction_overview'] = {
            'view': _should_grant_overview(user.role, perms),
        }
        user.permissions = perms
        user.save(update_fields=['permissions'])


def remove_construction_overview(apps, schema_editor):
    Role = apps.get_model('app', 'Role')
    User = apps.get_model('app', 'User')

    for role in Role.objects.all().iterator():
        if not isinstance(role.permissions, dict):
            continue
        if 'construction_overview' not in role.permissions:
            continue
        perms = dict(role.permissions)
        perms.pop('construction_overview', None)
        role.permissions = perms
        role.save(update_fields=['permissions'])

    for user in User.objects.all().iterator():
        if not isinstance(user.permissions, dict):
            continue
        if 'construction_overview' not in user.permissions:
            continue
        perms = dict(user.permissions)
        perms.pop('construction_overview', None)
        user.permissions = perms
        user.save(update_fields=['permissions'])


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0124_constructionwork_warranty_conversion'),
    ]

    operations = [
        migrations.RunPython(add_construction_overview, remove_construction_overview),
    ]
