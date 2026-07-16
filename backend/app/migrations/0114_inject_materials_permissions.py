"""Inject `materials` module into Role/User permission matrices."""

from django.db import migrations

MATERIALS_ACTIONS = ['view', 'create', 'edit', 'delete']
FULL_ACCESS_ROLES = frozenset({'admin', 'manager'})


def inject_materials_permissions(apps, schema_editor):
    Role = apps.get_model('app', 'Role')
    User = apps.get_model('app', 'User')

    for role in Role.objects.all():
        perms = role.permissions if isinstance(role.permissions, dict) else {}
        if 'materials' in perms and isinstance(perms.get('materials'), dict):
            # Already present — still sync users if needed below
            pass
        else:
            enabled = role.code in FULL_ACCESS_ROLES
            perms = dict(perms)
            perms['materials'] = {action: enabled for action in MATERIALS_ACTIONS}
            role.permissions = perms
            role.save(update_fields=['permissions'])

        User.objects.filter(role=role.code).update(permissions=role.permissions or {})

    # Users whose role row missing but role code is admin/manager
    for user in User.objects.filter(role__in=list(FULL_ACCESS_ROLES)):
        perms = user.permissions if isinstance(user.permissions, dict) else {}
        if 'materials' in perms:
            continue
        perms = dict(perms)
        perms['materials'] = {action: True for action in MATERIALS_ACTIONS}
        user.permissions = perms
        user.save(update_fields=['permissions'])


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0113_equipment_asset_warehouse'),
    ]

    operations = [
        migrations.RunPython(inject_materials_permissions, noop_reverse),
    ]
