/**
 * Shared UI permission helpers.
 *
 * Nguồn sự thật: user.permissions (JSON từ Role khi login /users/me).
 * Tab "Vai trò" chỉnh ma trận → lưu Role → đồng bộ User → login trả quyền đó.
 *
 * Fallback khi permissions trống:
 *  admin / manager → full access
 *  project_manager → projects only
 *  technician → no UI
 */

export const PROJECT_MANAGER_ROLE = 'project_manager'

/** Roles with unconditional full access when JSON permissions are empty. */
export const FULL_ACCESS_ROLES = ['admin', 'manager']

/** Roles that must not access the web UI at all. */
export const NO_UI_ROLES = ['technician']

// MODULE_MENU_MAP / ADMIN_ONLY_MODULES tự derive từ navigationConfig
import {
  MODULE_MENU_MAP as _MODULE_MENU_MAP,
  ADMIN_ONLY_MODULES,
} from './moduleConfig'
export const MODULE_MENU_MAP = _MODULE_MENU_MAP

const RESTRICTED_ADMIN_MODULE_SET = new Set(ADMIN_ONLY_MODULES)

export function isProjectManagerRole(user) {
  return user?.role === PROJECT_MANAGER_ROLE
}

export function isAdminRole(user) {
  return user?.role === 'admin'
}

export function isNoUiRole(user) {
  return NO_UI_ROLES.includes(user?.role)
}

function hasPermissionMatrix(user) {
  const perms = user?.permissions
  return Boolean(perms && typeof perms === 'object' && Object.keys(perms).length > 0)
}

export function hasPermission(user, module, action = 'view') {
  if (!user) return false

  // Technician → no UI access
  if (isNoUiRole(user)) return false

  // Ưu tiên ma trận JSON từ Role (tab Vai trò)
  if (hasPermissionMatrix(user)) {
    const modulePerms = user.permissions?.[module]
    if (!modulePerms || typeof modulePerms !== 'object') return false
    return modulePerms[action] === true
  }

  // Fallback khi chưa có ma trận (user cũ / role chưa seed)
  if (FULL_ACCESS_ROLES.includes(user.role)) return true

  if (user.role === PROJECT_MANAGER_ROLE) {
    if (module !== 'projects') return false
    if (action === 'delete') return false
    return action === 'view' || action === 'create' || action === 'edit'
  }

  return false
}

export function canViewModule(user, module) {
  return hasPermission(user, module, 'view')
}

export function getDefaultRoute(user) {
  if (isNoUiRole(user)) return '/no-access'
  if (isProjectManagerRole(user)) return '/projects'
  return '/'
}

export function resolveModuleForPath(pathname) {
  if (!pathname) return null
  // Bỏ query string nếu có (vd: /hr?tab=employees)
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

export function canAccessPath(user, pathname) {
  if (!user) return false

  // Technician → blocked from all UI paths
  if (isNoUiRole(user)) return false

  // Có ma trận JSON → kiểm tra theo module của path
  if (hasPermissionMatrix(user)) {
    if (pathname.startsWith('/projects')) {
      return hasPermission(user, 'projects', 'view')
    }
    const module = resolveModuleForPath(pathname)
    if (!module) return true
    return canViewModule(user, module)
  }

  // Fallback khi chưa có ma trận
  if (FULL_ACCESS_ROLES.includes(user.role)) return true

  if (user.role === PROJECT_MANAGER_ROLE) {
    return pathname.startsWith('/projects')
  }

  const module = resolveModuleForPath(pathname)
  if (!module) return true
  if (RESTRICTED_ADMIN_MODULE_SET.has(module)) return false
  return false
}

export function filterMenuItems(items, user) {
  if (!user) return []

  // Technician → no menu at all
  if (isNoUiRole(user)) return []

  // Có ma trận JSON → lọc theo từng module (kể cả admin/manager nếu Role bị thu hẹp)
  if (hasPermissionMatrix(user)) {
    return items
      .map((item) => {
        if (item.children) {
          const children = filterMenuItems(item.children, user)
          if (children.length === 0) return null
          return { ...item, children }
        }
        const menuPath = (item.key || '').split('?')[0]
        const module = MODULE_MENU_MAP[menuPath] || resolveModuleForPath(menuPath)
        if (!module) return item
        return canViewModule(user, module) ? item : null
      })
      .filter(Boolean)
  }

  // Fallback: admin/manager full menu khi chưa có JSON
  if (FULL_ACCESS_ROLES.includes(user.role)) return items

  return items
    .map((item) => {
      if (item.children) {
        const children = filterMenuItems(item.children, user)
        if (children.length === 0) return null
        return { ...item, children }
      }
      const menuPath = (item.key || '').split('?')[0]
      const module = MODULE_MENU_MAP[menuPath] || resolveModuleForPath(menuPath)
      if (!module) return item
      return canViewModule(user, module) ? item : null
    })
    .filter(Boolean)
}
