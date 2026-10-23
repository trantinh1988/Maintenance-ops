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
    'hr_overview',
    'hr_employees',
    'hr_attendance',
    'hr_schedule',
    'hr_kpi',
    'users_admin',
    'system_backup',
    'system_log',
    'system_host',
    'system_telegram',
})

# Mỗi mục menu = 1 module — khớp NAVIGATION_TREE
MODULE_ACTIONS = {
    'dashboard': ['view'],
    'construction_overview': ['view'],
    'projects': ['view', 'create', 'edit', 'delete'],
    'maintenance_overview': ['view'],
    'buildings': ['view', 'create', 'edit', 'delete'],
    'equipment': ['view', 'create', 'edit', 'delete'],
    'maintenance_plans': ['view', 'create', 'edit', 'delete'],
    'maintenance_reports': ['view', 'create', 'edit', 'delete'],
    'maintenance_history': ['view', 'create', 'edit', 'delete'],
    'maintenance_warranty': ['view', 'create', 'edit', 'delete'],
    'incidents_repairs_overview': ['view'],
    'incidents': ['view', 'create', 'edit', 'delete'],
    'repairs': ['view', 'create', 'edit', 'delete'],
    'repairs_revenue': ['view', 'create', 'edit', 'delete'],
    'assignments_maintenance': ['view', 'create', 'edit', 'delete'],
    'assignments_incidents': ['view', 'create', 'edit', 'delete'],
    'assignments_construction': ['view', 'create', 'edit', 'delete'],
    'tasks': ['view', 'edit'],
    'hr_overview': ['view'],
    'hr_employees': ['view', 'create', 'edit', 'delete'],
    'hr_attendance': ['view', 'create', 'edit', 'delete'],
    'hr_schedule': ['view'],
    'hr_kpi': ['view', 'create', 'edit', 'delete'],
    'materials': ['view', 'create', 'edit', 'delete'],
    'resources_operation': ['view', 'create', 'edit', 'delete'],
    'resources_technical': ['view', 'create', 'edit', 'delete'],
    'resources_system': ['view', 'create', 'edit', 'delete'],
    'resources_system_config': ['view', 'create', 'edit', 'delete'],
    'users_admin': ['view', 'create', 'edit', 'delete'],

    'system_backup': ['view', 'create', 'edit', 'delete'],
    'system_log': ['view'],
    'system_host': ['view'],
    'system_telegram': ['view', 'edit'],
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
    perms['construction_overview'] = {'view': True}
    perms['projects'] = {'view': True, 'create': True, 'edit': True, 'delete': False}
    # Hạng mục nhỏ — scoped theo Người phụ trách (leader) giống Dự án
    perms['assignments_construction'] = {
        'view': True,
        'create': True,
        'edit': True,
        'delete': False,
    }
    perms['tasks'] = {'view': True, 'edit': True}
    for module in ('resources_operation', 'resources_technical', 'resources_system', 'resources_system_config'):
        perms[module] = {
            'view': True,
            'create': True,
            'edit': True,
            'delete': False,
        }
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


def warehouse_keeper_permissions():
    """Thủ kho — Dashboard + Quản lý vật tư (full CRUD)."""
    perms = build_module_permissions(set())
    perms['dashboard'] = {'view': True}
    perms['materials'] = {
        'view': True,
        'create': True,
        'edit': True,
        'delete': True,
    }
    return perms


def hr_permissions():
    """
    Vai trò HR — full quyền menu «Quản lý Nhân sự».
    Không gồm users_admin / system_* (vẫn dành cho admin).
    """
    perms = build_module_permissions(set())
    perms['dashboard'] = {'view': True}
    perms['hr_overview'] = {'view': True}
    perms['hr_employees'] = {
        'view': True,
        'create': True,
        'edit': True,
        'delete': True,
    }
    perms['hr_attendance'] = {
        'view': True,
        'create': True,
        'edit': True,
        'delete': True,
    }
    perms['hr_schedule'] = {'view': True}
    perms['tasks'] = {'view': True, 'edit': False}
    perms['hr_kpi'] = {
        'view': True,
        'create': True,
        'edit': True,
        'delete': True,
    }
    return perms


ROLE_DEFAULT_PERMISSIONS = {
    'admin': full_permissions,
    'manager': full_permissions,
    'project_manager': project_manager_permissions,
    'technician': technician_permissions,
    'office': office_permissions,
    'sale': sale_permissions,
    'warehouse_keeper': warehouse_keeper_permissions,
    'hr': hr_permissions,
}


def normalize_permissions(value):
    """Chuẩn hoá dict quyền module → action → bool."""
    if not value or not isinstance(value, dict):
        return {}
    cleaned = {}
    for module, actions in value.items():
        if isinstance(actions, dict):
            cleaned[str(module)] = {str(k): bool(v) for k, v in actions.items()}
    return cleaned


# Key module của seed đời đầu (migration 0017/0076–0078). Các migration sau chỉ chèn thêm key mới
# vào seed cũ, nên một vai trò chưa từng lưu từ trang Vai trò có cả key cũ lẫn vài key mới.
LEGACY_MODULE_KEYS = frozenset({'maintenance', 'assignments', 'reports', 'users_employee'})


def uses_current_module_keys(perms):
    """True nếu ma trận đã dùng key module hiện tại (navigationConfig).

    Còn key đời cũ nghĩa là vai trò chưa từng được lưu lại từ trang Vai trò (lưu sẽ bỏ key cũ),
    nên coi là seed cũ dù đã có vài key mới được migration chèn vào.
    """
    if not perms:
        return True
    if any(key in LEGACY_MODULE_KEYS for key in perms):
        return False
    return any(key in MODULE_ACTIONS for key in perms)


def get_role_permissions_by_code(role_code):
    """
    Lấy ma trận quyền từ bảng Role (nguồn sự thật khi phân quyền Vai trò).
    Fallback về template mặc định nếu chưa có bản ghi Role hoặc còn seed key cũ.
    """
    if not role_code:
        return {}
    try:
        from app.models import Role
        role = Role.objects.filter(code=role_code).only('permissions').first()
        if role is not None:
            perms = normalize_permissions(role.permissions)
            # Seed cũ (maintenance/assignments/...) → dùng template mới cho system role
            if perms and not uses_current_module_keys(perms):
                factory = ROLE_DEFAULT_PERMISSIONS.get(role_code)
                return factory() if factory else perms
            return perms
    except Exception:
        pass
    factory = ROLE_DEFAULT_PERMISSIONS.get(role_code)
    return factory() if factory else {}


def resolve_effective_permissions(user):
    """Quyền hiệu lực khi login /me: ưu tiên Role.permissions theo user.role."""
    role_code = getattr(user, 'role', None)
    if not role_code:
        return normalize_permissions(getattr(user, 'permissions', None))

    try:
        from app.models import Role
        if Role.objects.filter(code=role_code).exists():
            return get_role_permissions_by_code(role_code)
    except Exception:
        pass

    stored = normalize_permissions(getattr(user, 'permissions', None))
    if stored:
        return stored
    factory = ROLE_DEFAULT_PERMISSIONS.get(role_code)
    return factory() if factory else {}


def sync_users_permissions_for_role(role):
    """Đồng bộ User.permissions cho mọi user cùng mã vai trò."""
    if not role or not getattr(role, 'code', None):
        return 0
    from app.models import User
    perms = normalize_permissions(getattr(role, 'permissions', None))
    return User.objects.filter(role=role.code).update(permissions=perms)
