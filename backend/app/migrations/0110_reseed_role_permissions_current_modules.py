"""Reseed Role.permissions to current MODULE_ACTIONS keys and sync User.permissions."""

from django.db import migrations


# Keep in sync with app.services.role_permissions.MODULE_ACTIONS / RESTRICTED_ADMIN_MODULES
RESTRICTED_ADMIN_MODULES = frozenset({
    'hr_employees',
    'hr_attendance',
    'hr_schedule',
    'hr_kpi',
    'users_admin',
    'system_backup',
    'system_log',
})

MODULE_ACTIONS = {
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
    'users_admin': ['view', 'create', 'edit', 'delete'],
    'system_backup': ['view', 'create', 'edit', 'delete'],
    'system_log': ['view'],
}


def _full():
    perms = {}
    for module, actions in MODULE_ACTIONS.items():
        perms[module] = {action: True for action in actions}
    return perms


def _project_manager():
    perms = {m: {a: False for a in acts} for m, acts in MODULE_ACTIONS.items()}
    perms['projects'] = {'view': True, 'create': True, 'edit': True, 'delete': False}
    return perms


def _technician():
    return {m: {a: False for a in acts} for m, acts in MODULE_ACTIONS.items()}


def _office():
    perms = {m: {a: False for a in acts} for m, acts in MODULE_ACTIONS.items()}
    for module, actions in MODULE_ACTIONS.items():
        if module in RESTRICTED_ADMIN_MODULES:
            continue
        if 'view' in actions:
            perms[module]['view'] = True
    return perms


def _sale():
    perms = _office()
    perms['projects']['create'] = True
    perms['projects']['edit'] = True
    return perms


ROLE_TEMPLATES = {
    'admin': _full,
    'manager': _full,
    'technician': _technician,
    'project_manager': _project_manager,
    'office': _office,
    'sale': _sale,
}


def _uses_current_keys(perms):
    if not isinstance(perms, dict) or not perms:
        return False
    return any(k in MODULE_ACTIONS for k in perms)


def reseed_role_permissions(apps, schema_editor):
    Role = apps.get_model('app', 'Role')
    User = apps.get_model('app', 'User')

    for code, factory in ROLE_TEMPLATES.items():
        role = Role.objects.filter(code=code).first()
        new_perms = factory()
        if role is None:
            # Đảm bảo đủ system roles (vd. sale bị thiếu sau seed cũ)
            names = {
                'admin': 'Quản trị viên',
                'manager': 'Quản lý',
                'technician': 'Kỹ thuật viên',
                'project_manager': 'Quản lý dự án',
                'office': 'Văn phòng',
                'sale': 'Kinh doanh',
            }
            role = Role.objects.create(
                code=code,
                name=names.get(code, code),
                permissions=new_perms,
                status='active',
            )
            User.objects.filter(role=code).update(permissions=new_perms)
            continue

        # Chỉ ghi đè role hệ thống còn key cũ / rỗng — giữ nguyên nếu admin đã lưu ma trận mới
        if _uses_current_keys(role.permissions):
            User.objects.filter(role=role.code).update(permissions=role.permissions or {})
            continue
        role.permissions = new_perms
        role.save(update_fields=['permissions'])
        User.objects.filter(role=role.code).update(permissions=new_perms)


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0109_overtimerecord_work_type'),
    ]

    operations = [
        migrations.RunPython(reseed_role_permissions, noop_reverse),
    ]
