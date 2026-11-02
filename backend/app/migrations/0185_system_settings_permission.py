"""Ghi quyền system_settings vào Role/User (giống system_telegram ở 0171).

apply_permission_defaults chỉ bổ sung khi key còn thiếu lúc đọc API; nếu Role
đã lưu ma trận sau khi FE thêm ô Cài đặt mà chưa tích thì key = false và menu
ẩn. Migration này chốt mặc định: admin/manager = xem+sửa, còn lại = tắt.
"""

from django.db import migrations


def _grant(code):
    allowed = code in ('admin', 'manager')
    return {'view': allowed, 'edit': allowed}


def add_system_settings(apps, schema_editor):
    Role = apps.get_model('app', 'Role')
    User = apps.get_model('app', 'User')

    for role in Role.objects.all().iterator():
        if not isinstance(role.permissions, dict) or not role.permissions:
            continue
        perms = dict(role.permissions)
        perms['system_settings'] = _grant(role.code)
        role.permissions = perms
        role.save(update_fields=['permissions'])

    for user in User.objects.all().iterator():
        if not isinstance(user.permissions, dict) or not user.permissions:
            continue
        if 'system_settings' in user.permissions:
            continue
        perms = dict(user.permissions)
        perms['system_settings'] = _grant(user.role)
        user.permissions = perms
        user.save(update_fields=['permissions'])


def remove_system_settings(apps, schema_editor):
    Role = apps.get_model('app', 'Role')
    User = apps.get_model('app', 'User')

    for role in Role.objects.all().iterator():
        if not isinstance(role.permissions, dict) or 'system_settings' not in role.permissions:
            continue
        perms = dict(role.permissions)
        perms.pop('system_settings', None)
        role.permissions = perms
        role.save(update_fields=['permissions'])

    for user in User.objects.all().iterator():
        if not isinstance(user.permissions, dict) or 'system_settings' not in user.permissions:
            continue
        perms = dict(user.permissions)
        perms.pop('system_settings', None)
        user.permissions = perms
        user.save(update_fields=['permissions'])


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0184_gemini_model_3_8'),
    ]

    operations = [
        migrations.RunPython(add_system_settings, remove_system_settings),
    ]
