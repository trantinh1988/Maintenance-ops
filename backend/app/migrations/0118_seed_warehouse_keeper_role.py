"""Seed system role Thủ kho (warehouse_keeper) with materials permissions."""

from django.db import migrations


def _warehouse_keeper_perms():
    # Keep in sync with role_permissions.MODULE_ACTIONS / warehouse_keeper_permissions
    modules = {
        'dashboard': ['view'],
        'projects': ['view', 'create', 'edit', 'delete'],
        'buildings': ['view', 'create', 'edit', 'delete'],
        'equipment': ['view', 'create', 'edit', 'delete'],
        'maintenance_plans': ['view', 'create', 'edit', 'delete'],
        'maintenance_reports': ['view', 'create', 'edit', 'delete'],
        'maintenance_history': ['view', 'create', 'edit', 'delete'],
        'maintenance_warranty': ['view', 'create', 'edit', 'delete'],
        'incidents': ['view', 'create', 'edit', 'delete'],
        'repairs': ['view', 'create', 'edit', 'delete'],
        'repairs_revenue': ['view', 'create', 'edit', 'delete'],
        'assignments_maintenance': ['view', 'create', 'edit', 'delete'],
        'assignments_incidents': ['view', 'create', 'edit', 'delete'],
        'assignments_construction': ['view', 'create', 'edit', 'delete'],
        'hr_employees': ['view', 'create', 'edit', 'delete'],
        'hr_attendance': ['view', 'create', 'edit', 'delete'],
        'hr_schedule': ['view'],
        'hr_kpi': ['view', 'create', 'edit', 'delete'],
        'materials': ['view', 'create', 'edit', 'delete'],
        'users_admin': ['view', 'create', 'edit', 'delete'],
        'system_backup': ['view', 'create', 'edit', 'delete'],
        'system_log': ['view'],
    }
    perms = {}
    for mod, actions in modules.items():
        perms[mod] = {a: False for a in actions}
    perms['dashboard'] = {'view': True}
    perms['materials'] = {a: True for a in modules['materials']}
    return perms


def seed_warehouse_keeper(apps, schema_editor):
    Role = apps.get_model('app', 'Role')
    User = apps.get_model('app', 'User')
    perms = _warehouse_keeper_perms()

    role, created = Role.objects.update_or_create(
        code='warehouse_keeper',
        defaults={
            'name': 'Thủ kho',
            'description': 'Quản lý vật tư kho: xuất/nhập/điều động thiết bị',
            'permissions': perms,
            'status': 'active',
        },
    )
    # Sync users already assigned this role code (if any)
    User.objects.filter(role='warehouse_keeper').update(permissions=role.permissions or perms)


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0117_alter_equipmentmovement_work_context_type'),
    ]

    operations = [
        migrations.RunPython(seed_warehouse_keeper, noop_reverse),
    ]
