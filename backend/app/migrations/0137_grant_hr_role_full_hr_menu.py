"""
Cấp full quyền menu «Quản lý Nhân sự» cho vai trò HR (code=hr).

Modules: hr_overview, hr_employees, hr_attendance, hr_schedule, hr_kpi.
Đồng bộ User.permissions cho mọi user role=hr.
"""

from django.db import migrations


HR_MENU_FULL = {
    'hr_overview': {'view': True},
    'hr_employees': {'view': True, 'create': True, 'edit': True, 'delete': True},
    'hr_attendance': {'view': True, 'create': True, 'edit': True, 'delete': True},
    'hr_schedule': {'view': True},
    'hr_kpi': {'view': True, 'create': True, 'edit': True, 'delete': True},
}


def grant_hr_full_menu(apps, schema_editor):
    Role = apps.get_model('app', 'Role')
    User = apps.get_model('app', 'User')

    role, _ = Role.objects.update_or_create(
        code='hr',
        defaults={
            'name': 'HR',
            'description': 'Quản lý nhân sự — full quyền menu Nhân sự',
            'status': 'active',
        },
    )
    perms = dict(role.permissions or {}) if isinstance(role.permissions, dict) else {}
    for module, actions in HR_MENU_FULL.items():
        perms[module] = dict(actions)
    # Đảm bảo có dashboard view để vào app
    dash = perms.get('dashboard') if isinstance(perms.get('dashboard'), dict) else {}
    dash = dict(dash)
    dash['view'] = True
    perms['dashboard'] = dash
    role.permissions = perms
    role.name = role.name or 'HR'
    role.status = role.status or 'active'
    role.save(update_fields=['permissions', 'name', 'status'])

    User.objects.filter(role='hr').update(permissions=perms)


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0136_daily_staffing_shift'),
    ]

    operations = [
        migrations.RunPython(grant_hr_full_menu, noop_reverse),
    ]
