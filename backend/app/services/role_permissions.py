"""
Default permission matrices for system roles.

THÊM MODULE MỚI (đồng bộ với frontend):
  1. Frontend: thêm node vào NAVIGATION_TREE trong
     frontend/src/utils/navigationConfig.js
     → mỗi trang/menu = 1 module RIÊNG (không dùng chung).
     → sidebar + "Phân quyền chi tiết" tự cập nhật.

  2. Backend: thêm key `module` tương ứng vào MODULE_ACTIONS bên dưới.

  3. Tạo migration mới để seed lại permissions cho các roles hiện tại nếu cần.
"""

# Modules bị chặn với office / sale (quản trị & HR)
RESTRICTED_ADMIN_MODULES = frozenset({
    'hr_employees',
    'hr_attendance',
    'hr_schedule',
    'hr_kpi',
    'users_admin',
    'system_backup',
    'system_log',
})

# Mỗi mục menu = 1 module — khớp NAVIGATION_TREE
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


def build_module_permissions(enabled_actions):
    perms = {}
    for module, actions in MODULE_ACTIONS.items():
        perms[module] = {action: action in enabled_actions for action in actions}
    return perms


def full_permissions():
    """Admin / Manager — full access to all modules."""
    enabled = []
    for actions in MODULE_ACTIONS.values():
        enabled.extend(actions)
    return build_module_permissions(set(enabled))


def project_manager_permissions():
    perms = build_module_permissions(set())
    perms['projects'] = {'view': True, 'create': True, 'edit': True, 'delete': False}
    return perms


def technician_permissions():
    """Technician — no UI access; empty permission template."""
    return build_module_permissions(set())


def office_permissions():
    """Office staff — view-only; cannot access user management / HR / hệ thống."""
    perms = build_module_permissions(set())
    for module, actions in MODULE_ACTIONS.items():
        if module in RESTRICTED_ADMIN_MODULES:
            continue
        if 'view' in actions:
            perms[module]['view'] = True
    return perms


def sale_permissions():
    """Sale — view all (trừ admin/HR); create/edit on projects only."""
    perms = build_module_permissions(set())
    for module, actions in MODULE_ACTIONS.items():
        if module in RESTRICTED_ADMIN_MODULES:
            continue
        if 'view' in actions:
            perms[module]['view'] = True
    perms['projects']['create'] = True
    perms['projects']['edit'] = True
    return perms
