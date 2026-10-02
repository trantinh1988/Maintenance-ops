"""Thêm module system_host (Cấu hình máy chủ) vào Role/User permissions."""

from django.db import migrations


def _grant(code):
    return {'view': code in ('admin', 'manager')}


def add_system_host(apps, schema_editor):
    Role = apps.get_model('app', 'Role')
    User = apps.get_model('app', 'User')

    for role in Role.objects.all().iterator():
        if not isinstance(role.permissions, dict) or not role.permissions:
            continue
        perms = dict(role.permissions)
        perms['system_host'] = _grant(role.code)
        role.permissions = perms
        role.save(update_fields=['permissions'])

    for user in User.objects.all().iterator():
        if not isinstance(user.permissions, dict) or not user.permissions:
            continue
        if 'system_host' in user.permissions:
            continue
        perms = dict(user.permissions)
        perms['system_host'] = _grant(user.role)
        user.permissions = perms
        user.save(update_fields=['permissions'])


def remove_system_host(apps, schema_editor):
    Role = apps.get_model('app', 'Role')
    User = apps.get_model('app', 'User')

    for role in Role.objects.all().iterator():
        if not isinstance(role.permissions, dict) or 'system_host' not in role.permissions:
            continue
        perms = dict(role.permissions)
        perms.pop('system_host', None)
        role.permissions = perms
        role.save(update_fields=['permissions'])

    for user in User.objects.all().iterator():
        if not isinstance(user.permissions, dict) or 'system_host' not in user.permissions:
            continue
        perms = dict(user.permissions)
        perms.pop('system_host', None)
        user.permissions = perms
        user.save(update_fields=['permissions'])


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0158_resource_file_site_name'),
    ]

    operations = [
        migrations.RunPython(add_system_host, remove_system_host),
    ]
