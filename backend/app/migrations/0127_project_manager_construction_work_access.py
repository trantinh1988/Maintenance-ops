"""Cấp quyền Hạng mục nhỏ cho project_manager (scoped theo Người phụ trách)."""

from django.db import migrations


PM_CONSTRUCTION_PERMS = {
    'view': True,
    'create': True,
    'edit': True,
    'delete': False,
}


def grant_pm_construction_access(apps, schema_editor):
    Role = apps.get_model('app', 'Role')
    User = apps.get_model('app', 'User')

    for role in Role.objects.filter(code='project_manager').iterator():
        perms = dict(role.permissions or {}) if isinstance(role.permissions, dict) else {}
        perms['assignments_construction'] = dict(PM_CONSTRUCTION_PERMS)
        if 'construction_overview' not in perms:
            perms['construction_overview'] = {'view': True}
        role.permissions = perms
        role.save(update_fields=['permissions'])

    for user in User.objects.filter(role='project_manager').iterator():
        perms = dict(user.permissions or {}) if isinstance(user.permissions, dict) else {}
        perms['assignments_construction'] = dict(PM_CONSTRUCTION_PERMS)
        if 'construction_overview' not in perms:
            perms['construction_overview'] = {'view': True}
        user.permissions = perms
        user.save(update_fields=['permissions'])


def revoke_pm_construction_access(apps, schema_editor):
    Role = apps.get_model('app', 'Role')
    User = apps.get_model('app', 'User')
    empty = {'view': False, 'create': False, 'edit': False, 'delete': False}

    for role in Role.objects.filter(code='project_manager').iterator():
        if not isinstance(role.permissions, dict):
            continue
        perms = dict(role.permissions)
        perms['assignments_construction'] = dict(empty)
        role.permissions = perms
        role.save(update_fields=['permissions'])

    for user in User.objects.filter(role='project_manager').iterator():
        if not isinstance(user.permissions, dict):
            continue
        perms = dict(user.permissions)
        perms['assignments_construction'] = dict(empty)
        user.permissions = perms
        user.save(update_fields=['permissions'])


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0126_constructionworkfile'),
    ]

    operations = [
        migrations.RunPython(grant_pm_construction_access, revoke_pm_construction_access),
    ]
