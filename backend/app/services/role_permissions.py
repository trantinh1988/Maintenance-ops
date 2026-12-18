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
    'ot_settings',
    'ot_review',
    'ot_board',
    'users_admin',
    'system_backup',
    'system_log',
    'system_host',
    'system_telegram',
    'system_settings',
    # Trợ lý tra cứu đọc được mọi module mà người dùng có quyền xem → không tự cấp cho office / sale
    'data_assistant',
    # Sự kiện & Thiệp mời (2026-11-25): chỉ admin, manager, hr
    'events',
    # Thông báo nghỉ lễ / sự kiện (2026-11-27): như Sự kiện — admin, manager, hr
    'announcements',
    # Báo cáo tổng hợp cho lãnh đạo (2026-12-09): mặc định admin, manager
    'work_report',
    # Công tác phí (2026-12-11): admin, manager, hr
    'travel_allowance',
})

# Quyền chỉ dùng qua bot nhắn tin, không phải quyền vào web: không tính khi xét kỹ thuật viên có vào web không
# (password_reset._can_use_web, FE permissions.js#isNoUiRole).
BOT_ONLY_MODULES = frozenset({'bot_doc_search'})

# Mỗi mục menu = 1 module — khớp NAVIGATION_TREE
MODULE_ACTIONS = {
    'dashboard': ['view'],
    'construction_overview': ['view'],
    'projects': ['view', 'create', 'edit', 'delete'],
    'maintenance_overview': ['view'],
    'customers': ['view', 'create', 'edit', 'delete'],
    'buildings': ['view', 'create', 'edit', 'delete'],
    'equipment': ['view', 'create', 'edit', 'delete'],
    'maintenance_plans': ['view', 'create', 'edit', 'delete'],
    'maintenance_reports': ['view', 'create', 'edit', 'delete'],
    'maintenance_history': ['view', 'create', 'edit', 'delete'],
    'maintenance_warranty': ['view', 'create', 'edit', 'delete'],
    'incidents_repairs_overview': ['view'],
    # Báo cáo tổng hợp (2026-12-09): từng khối còn theo quyền Xem module nguồn
    'work_report': ['view', 'edit'],  # edit = cài đặt tự gửi báo cáo qua bot (GĐ3)
    'incidents': ['view', 'create', 'edit', 'delete'],
    'repairs': ['view', 'create', 'edit', 'delete'],
    'repairs_revenue': ['view', 'create', 'edit', 'delete'],
    'assignments_maintenance': ['view', 'create', 'edit', 'delete'],
    'assignments_incidents': ['view', 'create', 'edit', 'delete'],
    'assignments_construction': ['view', 'create', 'edit', 'delete'],
    # view_all = thấy việc của mọi người (không tích: chỉ việc mình phụ trách / thực hiện)
    # delete = xóa ảnh hiện trường (2026-11-16; mặc định chỉ admin — người tải lên không tự xóa)
    'tasks': ['view', 'view_all', 'edit', 'delete'],
    # Trợ lý tra cứu (nút trên header): chỉ có Xem — trợ lý không bao giờ ghi dữ liệu
    'data_assistant': ['view'],
    # Thông báo đẩy (chuông → điện thoại / máy tính): Xem = được bật và nhận trên thiết bị của mình
    'web_push': ['view'],
    # Tra cứu tài liệu qua bot Telegram / Zalo (2026-12-05): Xem = được hỏi bot về tài liệu Tài nguyên.
    # Không mở web: BOT_ONLY_MODULES không tính vào «technician đã được cấp quyền → vào web».
    'bot_doc_search': ['view'],
    'hr_overview': ['view'],
    'hr_employees': ['view', 'create', 'edit', 'delete'],
    'hr_attendance': ['view', 'create', 'edit', 'delete'],
    'hr_schedule': ['view'],
    # Cài đặt OT: edit = thông số vận hành (đặc tả 11.1–11.6), edit_pay = hệ số lương (11.7)
    'ot_settings': ['view', 'edit', 'edit_pay'],
    # Duyệt OT (đặc tả 13.3 #6): edit = duyệt / từ chối / chỉnh giờ phiếu OT
    'ot_review': ['view', 'edit'],
    # Bảng OT (tách khỏi Chấm công 2026-11-07): edit = chỉnh tay dòng OT / bỏ khóa
    'ot_board': ['view', 'edit'],
    # Công tác phí (2026-12-11): edit = km công trình / cặp / sửa km ngày; edit_rate = Cài đặt công tác phí
    'travel_allowance': ['view', 'edit', 'edit_rate'],
    'hr_kpi': ['view', 'create', 'edit', 'delete'],
    'materials': ['view', 'create', 'edit', 'delete'],
    # Sự kiện & Thiệp mời: Sửa = sửa thiệp, thêm khách, check-in (gửi thiệp ở GĐ2)
    'events': ['view', 'create', 'edit', 'delete'],
    'announcements': ['view', 'create', 'edit', 'delete'],
    'resources_operation': ['view', 'create', 'edit', 'delete'],
    'resources_technical': ['view', 'create', 'edit', 'delete'],
    'resources_system': ['view', 'create', 'edit', 'delete'],
    'resources_system_config': ['view', 'create', 'edit', 'delete'],
    'users_admin': ['view', 'create', 'edit', 'delete'],

    'system_backup': ['view', 'create', 'edit', 'delete'],
    'system_log': ['view'],
    'system_host': ['view'],
    'system_telegram': ['view', 'edit'],
    'system_settings': ['view', 'edit'],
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
    perms['tasks'] = {'view': True, 'view_all': False, 'edit': True, 'delete': False}
    perms['web_push'] = {'view': True}
    perms['bot_doc_search'] = {'view': True}
    for module in ('resources_operation', 'resources_technical', 'resources_system', 'resources_system_config'):
        perms[module] = {
            'view': True,
            'create': True,
            'edit': True,
            'delete': False,
        }
    return perms


def technician_permissions():
    """Technician — no UI access; chỉ được hỏi bot tra tài liệu (không phải quyền web)."""
    perms = build_module_permissions(set())
    perms['bot_doc_search'] = {'view': True}
    return perms


def office_permissions():
    """Office staff — view-only; cannot access user management / HR / hệ thống."""
    perms = build_module_permissions(set())
    for module, actions in MODULE_ACTIONS.items():
        if module in RESTRICTED_ADMIN_MODULES or module in BOT_ONLY_MODULES:
            continue
        if 'view' in actions:
            perms[module]['view'] = True
    perms['tasks']['view_all'] = True
    return perms


def sale_permissions():
    """Sale — view all (trừ admin/HR); create/edit on projects only."""
    perms = build_module_permissions(set())
    for module, actions in MODULE_ACTIONS.items():
        if module in RESTRICTED_ADMIN_MODULES or module in BOT_ONLY_MODULES:
            continue
        if 'view' in actions:
            perms[module]['view'] = True
    perms['projects']['create'] = True
    perms['projects']['edit'] = True
    perms['tasks']['view_all'] = True
    return perms


def warehouse_keeper_permissions():
    """Thủ kho — Dashboard + Quản lý công cụ - dụng cụ (full CRUD)."""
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
    perms['ot_settings'] = {'view': True, 'edit': False, 'edit_pay': True}
    perms['ot_review'] = {'view': True, 'edit': True}
    perms['ot_board'] = {'view': True, 'edit': True}
    perms['travel_allowance'] = {'view': True, 'edit': True, 'edit_rate': True}
    perms['tasks'] = {'view': True, 'view_all': True, 'edit': False, 'delete': False}
    perms['web_push'] = {'view': True}
    perms['hr_kpi'] = {
        'view': True,
        'create': True,
        'edit': True,
        'delete': True,
    }
    perms['events'] = {'view': True, 'create': True, 'edit': True, 'delete': True}
    perms['announcements'] = {'view': True, 'create': True, 'edit': True, 'delete': True}
    return perms


def manager_permissions():
    """Quản lý: như admin, trừ hệ số lương OT (Nhân sự / Kế toán sửa)."""
    perms = full_permissions()
    perms['ot_settings'] = {'view': True, 'edit': True, 'edit_pay': False}
    perms['tasks']['delete'] = False  # xóa ảnh hiện trường: chỉ admin, vai trò khác cấp trên ma trận
    return perms


ROLE_DEFAULT_PERMISSIONS = {
    'admin': full_permissions,
    'manager': manager_permissions,
    'project_manager': project_manager_permissions,
    'technician': technician_permissions,
    'office': office_permissions,
    'sale': sale_permissions,
    'warehouse_keeper': warehouse_keeper_permissions,
    'hr': hr_permissions,
}


# Vai trò lưu trước khi có quyền tasks.view_all: mặc định thấy việc của mọi người khi đã có tasks.view.
# Vai trò tùy chỉnh mặc định chỉ thấy việc của mình (nhân viên hiện trường, Đội ngoài).
TASKS_VIEW_ALL_DEFAULT_ROLES = frozenset({'admin', 'manager', 'hr', 'office', 'sale'})
TASKS_PHOTO_DELETE_DEFAULT_ROLES = frozenset({'admin'})
# Giống Telegram (migration 0171): admin, manager.
SYSTEM_SETTINGS_DEFAULT_ROLES = frozenset({'admin', 'manager'})
# Trợ lý tra cứu (2026-10-29): admin, manager; vai trò khác bật trên tab Vai trò.
DATA_ASSISTANT_DEFAULT_ROLES = frozenset({'admin', 'manager'})
# Thông báo đẩy (2026-11-07): trước khi có ô này mọi người dùng web đều bật được → giữ nguyên,
# trừ thủ kho (chuông không có việc) và kỹ thuật viên (không vào web).
WEB_PUSH_DENIED_DEFAULT_ROLES = frozenset({'warehouse_keeper', 'technician'})
# Sự kiện & Thiệp mời (2026-11-25): người dùng chốt chỉ admin, manager, hr tạo / gửi thiệp.
EVENTS_DEFAULT_ROLES = frozenset({'admin', 'manager', 'hr'})
# Tra cứu tài liệu qua bot (2026-12-05, người dùng chốt): kỹ thuật + quản lý.
BOT_DOC_SEARCH_DEFAULT_ROLES = frozenset({'admin', 'manager', 'project_manager', 'technician'})
# Báo cáo tổng hợp cho lãnh đạo (2026-12-09, người dùng chốt): admin, manager.
WORK_REPORT_DEFAULT_ROLES = frozenset({'admin', 'manager'})
# Công tác phí (2026-12-11): admin, manager, hr (kế toán / nhân sự)
TRAVEL_ALLOWANCE_DEFAULT_ROLES = frozenset({'admin', 'manager', 'hr'})
OT_SETTINGS_DEFAULTS = {
    'admin': {'view': True, 'edit': True, 'edit_pay': True},
    'manager': {'view': True, 'edit': True, 'edit_pay': False},
    'hr': {'view': True, 'edit': False, 'edit_pay': True},
}


def apply_permission_defaults(role_code, perms):
    """Bổ sung quyền mới chưa có trong ma trận đã lưu (không ghi DB)."""
    tasks = perms.get('tasks') if isinstance(perms, dict) else None
    if isinstance(tasks, dict) and 'view_all' not in tasks:
        tasks['view_all'] = bool(tasks.get('view')) and role_code in TASKS_VIEW_ALL_DEFAULT_ROLES
    # Xóa ảnh hiện trường (2026-11-16): trước đây người tải lên tự xóa trong ngày → nay chỉ admin mặc định.
    if isinstance(tasks, dict) and 'delete' not in tasks:
        tasks['delete'] = role_code in TASKS_PHOTO_DELETE_DEFAULT_ROLES
    # Trang Hệ thống → Cài đặt (2026-10-27): ma trận lưu trước đó chưa có ô này.
    if isinstance(perms, dict) and perms and 'system_settings' not in perms:
        allowed = role_code in SYSTEM_SETTINGS_DEFAULT_ROLES
        perms['system_settings'] = {'view': allowed, 'edit': allowed}
    if isinstance(perms, dict) and perms and 'data_assistant' not in perms:
        perms['data_assistant'] = {'view': role_code in DATA_ASSISTANT_DEFAULT_ROLES}
    if isinstance(perms, dict) and perms and 'web_push' not in perms:
        perms['web_push'] = {'view': role_code not in WEB_PUSH_DENIED_DEFAULT_ROLES}
    # Kỹ thuật viên hay có ma trận rỗng (không vào web) → vẫn bổ sung; vai trò khác ma trận rỗng = chưa có ma trận
    # (admin / manager toàn quyền theo mẫu), không thêm để không biến thành «ma trận chỉ có một ô».
    if isinstance(perms, dict) and (perms or role_code == 'technician') and 'bot_doc_search' not in perms:
        perms['bot_doc_search'] = {'view': role_code in BOT_DOC_SEARCH_DEFAULT_ROLES}
    # Cài đặt OT (2026-10-31): admin đủ quyền, manager sửa thông số, hr sửa hệ số lương.
    if isinstance(perms, dict) and perms and 'ot_settings' not in perms:
        perms['ot_settings'] = dict(OT_SETTINGS_DEFAULTS.get(role_code, {'view': False, 'edit': False, 'edit_pay': False}))
    # Duyệt OT (2026-10-31): trước đây là quyền Chấm công → giữ đúng như Chấm công của vai trò đó.
    if isinstance(perms, dict) and perms and 'ot_review' not in perms:
        attendance = perms.get('hr_attendance') or {}
        perms['ot_review'] = {'view': bool(attendance.get('view')), 'edit': bool(attendance.get('edit'))}
    # Bảng OT (2026-11-07): trước là tab Ngoài giờ của Chấm công → giữ đúng như Chấm công của vai trò đó.
    if isinstance(perms, dict) and perms and 'ot_board' not in perms:
        attendance = perms.get('hr_attendance') or {}
        perms['ot_board'] = {
            'view': bool(attendance.get('view')),
            'edit': bool(attendance.get('edit') or attendance.get('create')),
        }
    # Khách hàng (2026-11-28): ai có quyền Công trình bảo trì thì có cùng quyền Khách hàng
    if isinstance(perms, dict) and perms and 'customers' not in perms:
        buildings = perms.get('buildings') or {}
        perms['customers'] = {action: bool(buildings.get(action)) for action in MODULE_ACTIONS['customers']}
    if isinstance(perms, dict) and perms and 'events' not in perms:
        allowed = role_code in EVENTS_DEFAULT_ROLES
        perms['events'] = {action: allowed for action in MODULE_ACTIONS['events']}
    # Thông báo (2026-11-27): cùng nhóm mặc định với Sự kiện
    if isinstance(perms, dict) and perms and 'announcements' not in perms:
        allowed = role_code in EVENTS_DEFAULT_ROLES
        perms['announcements'] = {action: allowed for action in MODULE_ACTIONS['announcements']}
    if isinstance(perms, dict) and perms and 'work_report' not in perms:
        perms['work_report'] = {'view': role_code in WORK_REPORT_DEFAULT_ROLES}
    # Cài đặt gửi tự động (2026-12-10): vai trò đã lưu trước khi có ô Sửa → mặc định như ô Xem của nhóm mặc định
    work_report = perms.get('work_report') if isinstance(perms, dict) else None
    if isinstance(work_report, dict) and 'edit' not in work_report:
        work_report['edit'] = bool(work_report.get('view')) and role_code in WORK_REPORT_DEFAULT_ROLES
    if isinstance(perms, dict) and perms and 'travel_allowance' not in perms:
        allowed = role_code in TRAVEL_ALLOWANCE_DEFAULT_ROLES
        perms['travel_allowance'] = {action: allowed for action in MODULE_ACTIONS['travel_allowance']}
    return perms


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
            return apply_permission_defaults(role_code, perms)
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
        return apply_permission_defaults(role_code, stored)
    factory = ROLE_DEFAULT_PERMISSIONS.get(role_code)
    return factory() if factory else {}


def sync_users_permissions_for_role(role):
    """Đồng bộ User.permissions cho mọi user cùng mã vai trò."""
    if not role or not getattr(role, 'code', None):
        return 0
    from app.models import User
    perms = normalize_permissions(getattr(role, 'permissions', None))
    return User.objects.filter(role=role.code).update(permissions=perms)
