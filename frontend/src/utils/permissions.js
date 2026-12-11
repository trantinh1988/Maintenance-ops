/**
 * Shared UI permission helpers.
 *
 * Nguồn sự thật: user.permissions (JSON từ Role — tab "Phân quyền chi tiết").
 * Mọi role (kể cả admin/manager) đều tuân theo ma trận khi đã có dữ liệu.
 */

import {
  MODULE_MENU_MAP as _MODULE_MENU_MAP,
  ADMIN_ONLY_MODULES,
  MODULE_ACTIONS,
} from './moduleConfig'
import { flattenNavigationLeaves } from './navigationConfig'

export const MODULE_MENU_MAP = _MODULE_MENU_MAP
export const PROJECT_MANAGER_ROLE = 'project_manager'
export const WAREHOUSE_KEEPER_ROLE = 'warehouse_keeper'

/** Roles with unconditional full access ONLY when JSON permissions are empty. */
export const FULL_ACCESS_ROLES = ['admin', 'manager']

/** Khớp backend apply_permission_defaults — ma trận lưu trước khi có ô Cài đặt / Trợ lý tra cứu. */
const SYSTEM_SETTINGS_DEFAULT_ROLES = new Set(['admin', 'manager'])
const DATA_ASSISTANT_DEFAULT_ROLES = new Set(['admin', 'manager'])
// Báo cáo tổng hợp (2026-12-09): mirror WORK_REPORT_DEFAULT_ROLES của role_permissions.py
const WORK_REPORT_DEFAULT_ROLES = new Set(['admin', 'manager'])
// Thông báo đẩy: mọi vai trò dùng web, trừ thủ kho (khớp backend WEB_PUSH_DENIED_DEFAULT_ROLES)
const WEB_PUSH_DENIED_DEFAULT_ROLES = new Set(['warehouse_keeper', 'technician'])
// Tra cứu tài liệu qua bot (khớp backend BOT_DOC_SEARCH_DEFAULT_ROLES)
const BOT_DOC_SEARCH_DEFAULT_ROLES = new Set(['admin', 'manager', 'project_manager', 'technician'])
// Quyền chỉ dùng qua bot nhắn tin — không tính là «đã cấp quyền vào web» (backend BOT_ONLY_MODULES)
const BOT_ONLY_MODULES = new Set(['bot_doc_search'])
// Sự kiện & Thiệp mời (khớp backend EVENTS_DEFAULT_ROLES)
const EVENTS_DEFAULT_ROLES = new Set(['admin', 'manager', 'hr'])

/** Roles that stay off the web until the role matrix grants at least one action. */
export const NO_UI_ROLES = ['technician']

/**
 * Vai trò chỉ thấy việc mình phụ trách / được phân công dù có quyền xem module
 * (khớp backend permissions.SCOPED_ROLES). Mọi vai trò khác có quyền xem = xem toàn bộ.
 */
export const SCOPED_ROLES = ['technician', 'project_manager']

export function isScopedRole(user) {
  return SCOPED_ROLES.includes(user?.role)
}

/** Bảng công việc: thấy việc của mọi người (backend staff_task_service.user_oversees_tasks). */
export function seesAllTasks(user) {
  return !isScopedRole(user) && hasPermission(user, 'tasks', 'view') && hasPermission(user, 'tasks', 'view_all')
}

function grantsAnyAction(permissions) {
  if (!permissions || typeof permissions !== 'object') return false
  return Object.entries(permissions).some(([module, actions]) => (
    !BOT_ONLY_MODULES.has(module)
    && actions
    && typeof actions === 'object'
    && Object.values(actions).some((granted) => granted === true)
  ))
}

export function isNoUiRole(user) {
  if (!NO_UI_ROLES.includes(user?.role)) return false
  // Đã cấp quyền trên tab Vai trò → vào web theo ma trận, giống các vai trò khác
  return !grantsAnyAction(user?.permissions)
}

const RESTRICTED_ADMIN_MODULE_SET = new Set(ADMIN_ONLY_MODULES)

export function isTechnicianRole(user) {
  return user?.role === 'technician'
}

export function isProjectManagerRole(user) {
  const role = user?.role
  if (!role) return false
  if (typeof role === 'string') {
    return role === PROJECT_MANAGER_ROLE || role.toLowerCase() === PROJECT_MANAGER_ROLE
  }
  if (typeof role === 'object') {
    return role.code === PROJECT_MANAGER_ROLE || role.role === PROJECT_MANAGER_ROLE
  }
  return false
}

export function isWarehouseKeeperRole(user) {
  return user?.role === WAREHOUSE_KEEPER_ROLE
}

export function isAdminRole(user) {
  return user?.role === 'admin'
}

function hasPermissionMatrix(user) {
  const perms = user?.permissions
  return Boolean(perms && typeof perms === 'object' && Object.keys(perms).length > 0)
}

/**
 * @returns {{ view: boolean, create: boolean, edit: boolean, delete: boolean }}
 */
export function getModuleActions(user, module) {
  const actions = MODULE_ACTIONS[module] || ['view', 'create', 'edit', 'delete']
  const result = {}
  actions.forEach((action) => {
    result[action] = hasPermission(user, module, action)
  })
  // Đảm bảo đủ 4 action phổ biến cho UI
  ;['view', 'create', 'edit', 'delete'].forEach((action) => {
    if (result[action] === undefined) {
      result[action] = hasPermission(user, module, action)
    }
  })
  return result
}

export function hasPermission(user, module, action = 'view') {
  if (!user) return false
  if (isNoUiRole(user)) return false

  // Ưu tiên ma trận JSON từ Role (tab Vai trò) — kể cả admin/manager
  if (hasPermissionMatrix(user)) {
    const modulePerms = user.permissions?.[module]
    if (!modulePerms || typeof modulePerms !== 'object') {
      // Module mới chưa có trong JSON đã lưu: mặc định admin/manager được Cài đặt
      if (module === 'system_settings' && SYSTEM_SETTINGS_DEFAULT_ROLES.has(user.role)) {
        return action === 'view' || action === 'edit'
      }
      if (module === 'data_assistant' && DATA_ASSISTANT_DEFAULT_ROLES.has(user.role)) {
        return action === 'view'
      }
      if (module === 'work_report' && WORK_REPORT_DEFAULT_ROLES.has(user.role)) {
        return action === 'view' || action === 'edit'
      }
      if (module === 'web_push' && !WEB_PUSH_DENIED_DEFAULT_ROLES.has(user.role)) {
        return action === 'view'
      }
      if (module === 'bot_doc_search' && BOT_DOC_SEARCH_DEFAULT_ROLES.has(user.role)) {
        return action === 'view'
      }
      if ((module === 'events' || module === 'announcements') && EVENTS_DEFAULT_ROLES.has(user.role)) return true
      // Công tác phí (2026-12-11): mirror TRAVEL_ALLOWANCE_DEFAULT_ROLES (admin, manager, hr)
      if (module === 'travel_allowance' && EVENTS_DEFAULT_ROLES.has(user.role)) return true
      // Khách hàng (2026-11-28): như Công trình bảo trì của vai trò đó (BE apply_permission_defaults)
      if (module === 'customers') return user.permissions?.buildings?.[action] === true
      return false
    }
    return modulePerms[action] === true
  }

  // Fallback khi chưa có ma trận (user cũ / role chưa seed)
  if (FULL_ACCESS_ROLES.includes(user.role)) return true

  if (user.role === PROJECT_MANAGER_ROLE) {
    if (module === 'construction_overview') return action === 'view'
    if (module === 'assignments_construction') {
      if (action === 'delete') return false
      return action === 'view' || action === 'create' || action === 'edit'
    }
    if (
      module === 'resources_operation'
      || module === 'resources_technical'
      || module === 'resources_system'
      || module === 'resources_system_config'
    ) {
      if (action === 'delete') return false
      return action === 'view' || action === 'create' || action === 'edit'
    }
    if (module !== 'projects') return false
    if (action === 'delete') return false
    return action === 'view' || action === 'create' || action === 'edit'
  }

  return false
}

export function canViewModule(user, module) {
  return hasPermission(user, module, 'view')
}

function isMobileViewport() {
  if (typeof window === 'undefined') return false
  return window.innerWidth < 768
}

export function getDefaultRoute(user) {
  if (!user || isNoUiRole(user)) return '/no-access'
  if (isWarehouseKeeperRole(user) && canViewModule(user, 'materials')) return '/materials'
  if (isProjectManagerRole(user)) {
    // Mobile: trang mặc định = Tổng quan; Desktop: Dự án
    if (isMobileViewport() && canViewModule(user, 'construction_overview')) {
      return '/construction-mgmt/overview'
    }
    if (canViewModule(user, 'projects')) return '/projects'
  }
  if (canViewModule(user, 'dashboard')) return '/'

  const leaves = flattenNavigationLeaves().filter((leaf) => leaf.module && !leaf.hidden && !leaf.noPage)
  const rank = (leaf) => {
    const i = DEFAULT_ROUTE_ORDER.indexOf(leaf.module)
    return i < 0 ? DEFAULT_ROUTE_ORDER.length : i
  }
  for (const leaf of [...leaves].sort((a, b) => rank(a) - rank(b))) {
    if (!canViewModule(user, leaf.module)) continue
    const path = String(leaf.path || leaf.routes?.[0] || '').split('?')[0]
    if (path) return path
  }
  return '/no-access'
}

/**
 * Thứ tự chọn trang mặc định khi không có Dashboard — giữ theo menu trước đợt sắp lại menu
 * (2026-10-30), để vai trò đã cấu hình không bị đổi trang vào sau đăng nhập.
 */
const DEFAULT_ROUTE_ORDER = [
  'tasks',
  'construction_overview', 'projects', 'assignments_construction',
  'maintenance_overview', 'buildings', 'equipment', 'maintenance_plans', 'maintenance_reports', 'maintenance_history',
  'maintenance_warranty',
  'incidents_repairs_overview', 'assignments_maintenance', 'incidents', 'repairs', 'repairs_revenue',
  'hr_overview', 'hr_employees', 'hr_attendance', 'hr_schedule',
  'materials',
]

export function resolveModuleForPath(pathname) {
  if (!pathname) return null
  const path = pathname.split('?')[0]
  if (MODULE_MENU_MAP[path]) return MODULE_MENU_MAP[path]
  const entries = Object.entries(MODULE_MENU_MAP).sort((a, b) => b[0].length - a[0].length)
  for (const [prefix, module] of entries) {
    if (path === prefix || path.startsWith(`${prefix}/`)) {
      return module
    }
  }
  return null
}

/** Leaf dùng `accessAny`: vào được nếu có quyền xem một trong các module liệt kê. */
function explicitAccessAny(pathname) {
  const path = String(pathname || '').split('?')[0]
  for (const leaf of flattenNavigationLeaves()) {
    if (!leaf.accessAny?.length) continue
    const routes = (leaf.routes?.length ? leaf.routes : leaf.path ? [leaf.path] : [])
      .map((route) => String(route).split('?')[0])
    if (routes.some((route) => path === route || path.startsWith(`${route}/`))) {
      return leaf.accessAny
    }
  }
  return null
}

export function canAccessPath(user, pathname) {
  if (!user) return false
  if (isNoUiRole(user)) return false

  const accessAny = explicitAccessAny(pathname)
  if (accessAny) {
    if (!hasPermissionMatrix(user) && FULL_ACCESS_ROLES.includes(user.role)) return true
    return accessAny.some((module) => canViewModule(user, module))
  }

  if (hasPermissionMatrix(user)) {
    if (pathname.startsWith('/projects')) {
      return hasPermission(user, 'projects', 'view')
    }
    // Sửa chữa + tab Doanh thu: vào /repairs nếu có quyền repairs hoặc repairs_revenue
    if (pathname === '/repairs' || pathname.startsWith('/repairs/')) {
      return canViewModule(user, 'repairs') || canViewModule(user, 'repairs_revenue')
    }
    const module = resolveModuleForPath(pathname)
    if (!module) return true
    if (canViewModule(user, module)) return true
    // Legacy: role chỉ có module Công việc sự cố cũ → vẫn vào trang Sự cố
    if (module === 'incidents' && canViewModule(user, 'assignments_incidents')) {
      return true
    }
    return false
  }

  if (FULL_ACCESS_ROLES.includes(user.role)) return true

  if (user.role === PROJECT_MANAGER_ROLE) {
    return (
      pathname.startsWith('/projects')
      || pathname.startsWith('/construction-mgmt')
      || pathname.startsWith('/assignments/construction')
      || pathname.startsWith('/resources')
    )
  }

  const module = resolveModuleForPath(pathname)
  if (!module) return true
  if (RESTRICTED_ADMIN_MODULE_SET.has(module)) return false
  return false
}

export function filterMenuItems(items, user) {
  if (!user) return []
  if (isNoUiRole(user)) return []

  const filterTree = (list) =>
    (list || [])
      .map((item) => {
        if (item.children) {
          const children = filterTree(item.children)
          if (children.length === 0) return null
          return { ...item, children }
        }
        const menuPath = (item.key || '').split('?')[0]
        const accessAny = explicitAccessAny(menuPath)
        if (accessAny) {
          return accessAny.some((mod) => canViewModule(user, mod)) ? item : null
        }
        const module =
          item.module ||
          MODULE_MENU_MAP[menuPath] ||
          resolveModuleForPath(menuPath)
        if (!module) return item
        return canViewModule(user, module) ? item : null
      })
      .filter(Boolean)

  // Có ma trận → luôn lọc theo module (kể cả admin/manager)
  if (hasPermissionMatrix(user)) {
    return filterTree(items)
  }

  // Fallback: admin/manager full menu khi chưa có JSON
  if (FULL_ACCESS_ROLES.includes(user.role)) return items

  return filterTree(items)
}
