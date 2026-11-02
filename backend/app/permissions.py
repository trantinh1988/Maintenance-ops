"""
Custom Permission Classes

Nguyên tắc phân quyền (khớp frontend utils/permissions.js):
- Ma trận trên tab Vai trò (module → view/create/edit/delete) là nguồn sự thật cho MỌI vai trò,
  kể cả manager. Không kiểm tra mã vai trò để cho thêm quyền.
- Có quyền xem module = xem toàn bộ dữ liệu module đó, trừ SCOPED_ROLES (chỉ việc của mình).
  Bảng công việc là bảng việc cá nhân: thấy việc của mọi người cần thêm quyền tasks.view_all.
- Chỉ vài thao tác giữ riêng cho admin (IsAdminUser): sửa ma trận vai trò, mật khẩu / vai trò của
  tài khoản đăng nhập, khôi phục cơ sở dữ liệu — vì chúng cho phép tự nâng quyền hoặc ghi đè toàn bộ.
"""
from rest_framework import permissions

# Vai trò luôn chỉ thấy việc mình phụ trách / được phân công, dù được tích quyền gì.
SCOPED_ROLES = frozenset({'technician', 'project_manager'})


def is_scoped_role(user):
    return getattr(user, 'role', None) in SCOPED_ROLES


class IsAdminUser(permissions.BasePermission):
    """
    Permission class để kiểm tra user có phải admin không
    """
    def has_permission(self, request, view):
        return (
            request.user and
            request.user.is_authenticated and
            request.user.role == 'admin'
        )


class IsAdminOrReadOnly(permissions.BasePermission):
    """
    Permission class: Admin có quyền đầy đủ, user khác chỉ đọc
    """
    def has_permission(self, request, view):
        if request.method in permissions.SAFE_METHODS:
            return request.user and request.user.is_authenticated
        return (
            request.user and
            request.user.is_authenticated and
            request.user.role == 'admin'
        )


class IsAdminOrManagerOrHREmployees(permissions.BasePermission):
    """
    Người dùng / hồ sơ nhân viên.
    Đọc: mọi user đã đăng nhập (dropdown chọn người ở mọi module).
    Ghi: quyền tương ứng trên hr_employees hoặc users_admin. UserSerializer.validate còn giới hạn
    người không phải admin chỉ được ghi hồ sơ nhân viên, không chạm tài khoản đăng nhập.
    """

    message = 'Bạn không có quyền thực hiện thao tác này.'

    def has_permission(self, request, view):
        user = request.user
        if not user or not user.is_authenticated:
            return False
        if request.method in permissions.SAFE_METHODS:
            return True
        if getattr(user, 'role', None) == 'admin':
            return True
        required = resolve_required_module_action(view, request)
        return (
            user_has_module_action(user, 'hr_employees', required)
            or user_has_module_action(user, 'users_admin', required)
        )


class IsAdminOrRolesReadForHR(permissions.BasePermission):
    """
    Vai trò (Role):
    - Ghi (sửa ma trận quyền): chỉ admin — ai sửa được ma trận thì tự nâng quyền được.
    - Đọc: quyền xem Quản trị viên (users_admin) hoặc Nhân viên (hr_employees, dropdown form NV).
    """

    message = 'Bạn không có quyền thực hiện thao tác này.'

    def has_permission(self, request, view):
        user = request.user
        if not user or not user.is_authenticated:
            return False
        if getattr(user, 'role', None) == 'admin':
            return True
        if request.method not in permissions.SAFE_METHODS:
            return False
        return (
            user_has_module_action(user, 'hr_employees', 'view')
            or user_has_module_action(user, 'users_admin', 'view')
        )


def user_can_manage_hr_employees(user, *, write=False):
    """Quyền trên hr_employees (xem / tạo|sửa|xóa) theo ma trận."""
    if not user or not getattr(user, 'is_authenticated', False):
        return False
    if getattr(user, 'role', None) == 'admin':
        return True
    if write:
        return (
            user_has_module_action(user, 'hr_employees', 'edit')
            or user_has_module_action(user, 'hr_employees', 'create')
            or user_has_module_action(user, 'hr_employees', 'delete')
        )
    return user_has_module_action(user, 'hr_employees', 'view')


def user_has_module_action(user, module, action='view'):
    """
    Kiểm tra ma trận quyền hiệu lực (Role.permissions / user.permissions).
    Khớp frontend hasPermission + resolve_effective_permissions.
    """
    if not user or not getattr(user, 'is_authenticated', False):
        return False
    if not module or not action:
        return False
    try:
        from app.services.role_permissions import resolve_effective_permissions
        perms = resolve_effective_permissions(user) or {}
    except Exception:
        perms = getattr(user, 'permissions', None) or {}
    if not isinstance(perms, dict):
        return False
    mod = perms.get(module)
    return isinstance(mod, dict) and mod.get(action) is True


def resolve_required_module_action(view, request):
    """
    Suy ra action cần có (view|create|edit|delete) từ view.action / method.
    View có thể khai báo:
      module_key = 'materials'
      module_action_map = {'checkout': 'edit', 'delete_slip': 'delete', ...}
    """
    action_name = getattr(view, 'action', None) or ''
    action_map = getattr(view, 'module_action_map', None) or {}
    if action_name in action_map:
        return action_map[action_name]
    # APIView không có view.action: khai báo theo method, vd. {'POST': 'view'}
    method_map = getattr(view, 'module_method_actions', None) or {}
    if (request.method or '').upper() in method_map:
        return method_map[(request.method or '').upper()]

    if action_name in ('list', 'retrieve', 'metadata'):
        return 'view'
    if action_name == 'create':
        return 'create'
    if action_name in ('update', 'partial_update'):
        return 'edit'
    if action_name == 'destroy':
        return 'delete'

    method = (request.method or 'GET').upper()
    if method in permissions.SAFE_METHODS:
        return 'view'
    if method == 'POST':
        # Custom POST không map → mặc định edit (vd. checkout/checkin)
        return 'edit'
    if method in ('PUT', 'PATCH'):
        return 'edit'
    if method == 'DELETE':
        return 'delete'
    return 'view'


class HasModulePermission(permissions.BasePermission):
    """
    Chặn API theo module trong ma trận «Phân quyền chi tiết».

    View bắt buộc set:
      module_key = 'materials'   # hoặc module khác

    Tuỳ chọn:
      module_action_map = {
          'tree': 'view',
          'checkout': 'edit',
          'delete_slip': 'delete',
      }
    """

    message = 'Bạn không có quyền thực hiện thao tác này.'

    def has_permission(self, request, view):
        if not request.user or not request.user.is_authenticated:
            return False

        module = getattr(view, 'module_key', None)
        if not module:
            # View chưa cấu hình module → chỉ yêu cầu đăng nhập
            return True

        required = resolve_required_module_action(view, request)
        return user_has_module_action(request.user, module, required)


class ModuleWritePermission(permissions.BasePermission):
    """
    Đọc: mọi user đã đăng nhập (dropdown / tra cứu chéo giữa các module).
    Ghi (create/edit/delete + action POST/PUT/PATCH/DELETE): cần action tương ứng
    trên ÍT NHẤT MỘT module trong `view.write_modules` — khớp ma trận «Phân quyền chi tiết».

    Ngoại lệ: PATCH/PUT chỉ chứa trường ngoài giờ (overtime_dates / overtime_date_notes)
    → cho người được quản lý OT (Lịch công tác / Chấm công), xem overtime_utils.
    """

    message = 'Bạn không có quyền thực hiện thao tác này.'

    def has_permission(self, request, view):
        user = request.user
        if not user or not user.is_authenticated:
            return False
        if request.method in permissions.SAFE_METHODS:
            return True
        modules = getattr(view, 'write_modules', None) or ()
        if not modules:
            return True
        required = resolve_required_module_action(view, request)
        if any(user_has_module_action(user, module, required) for module in modules):
            return True
        return _is_overtime_only_update(request) and _user_can_manage_overtime(user)


def _is_overtime_only_update(request):
    if request.method not in ('PATCH', 'PUT'):
        return False
    from app.overtime_utils import OVERTIME_FIELD_NAMES
    try:
        keys = set(request.data.keys())
    except AttributeError:
        return False
    return bool(keys) and keys.issubset(OVERTIME_FIELD_NAMES)


def _user_can_manage_overtime(user):
    from app.overtime_utils import user_can_manage_overtime
    return user_can_manage_overtime(user)


class CanViewSystemLog(permissions.BasePermission):
    """Nhật ký hệ thống / lịch sử đăng nhập: quyền system_log.view."""

    message = 'Bạn không có quyền xem nhật ký hệ thống.'

    def has_permission(self, request, view):
        user = request.user
        if not user or not user.is_authenticated:
            return False
        return user_has_module_action(user, 'system_log', 'view')


RESOURCE_CATEGORY_MODULES = {
    'operation': 'resources_operation',
    'technical': 'resources_technical',
    'system_info': 'resources_system',
}


class ResourceBrandPermission(permissions.BasePermission):
    """Thêm hãng: cần quyền tạo tài liệu trên Hướng dẫn vận hành hoặc Tài liệu kỹ thuật."""

    message = 'Bạn không có quyền thêm hãng.'

    def has_permission(self, request, view):
        if request.method in permissions.SAFE_METHODS:
            return True
        user = request.user
        if not user or not user.is_authenticated:
            return False
        return any(
            user_has_module_action(user, module, 'create')
            for module in ('resources_operation', 'resources_system')
        )


class ResourceFilePermission(permissions.BasePermission):
    """Quyền theo category: mỗi trang Tài Nguyên là một module riêng."""

    message = 'Bạn không có quyền thực hiện thao tác này.'

    def has_permission(self, request, view):
        user = request.user
        if not user or not user.is_authenticated:
            return False

        action_name = getattr(view, 'action', None) or ''
        if action_name == 'list':
            category = request.query_params.get('category')
            if category:
                module = RESOURCE_CATEGORY_MODULES.get(category)
                if not module:
                    return False
                return user_has_module_action(user, module, 'view')
            return any(
                user_has_module_action(user, module, 'view')
                for module in RESOURCE_CATEGORY_MODULES.values()
            )

        if action_name == 'sites':
            return user_has_module_action(user, 'resources_technical', 'view')

        if action_name == 'create':
            category = None
            if hasattr(request, 'data') and hasattr(request.data, 'get'):
                category = request.data.get('category')
            module = RESOURCE_CATEGORY_MODULES.get(category)
            if not module:
                return False
            return user_has_module_action(user, module, 'create')

        return True

    def has_object_permission(self, request, view, obj):
        module = RESOURCE_CATEGORY_MODULES.get(getattr(obj, 'category', None))
        if not module:
            return False
        required = resolve_required_module_action(view, request)
        return user_has_module_action(request.user, module, required)
