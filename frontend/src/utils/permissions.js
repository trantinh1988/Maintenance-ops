/**
 * Shared UI permission helpers (uses User.permissions JSON from login/API).
 *
 * Role behaviour summary:
 *  admin / manager      → full access to everything
 *  project_manager      → projects module only (assigned projects on backend)
 *  office               → view-only on all modules; no user/backup management
 *  sale                 → view-only on all modules + create/edit on projects; no user/backup
 *  technician           → NO UI access (mobile app only)
 */

export const PROJECT_MANAGER_ROLE = 'project_manager'

/** Roles with unconditional full access — bypass JSON permission checks. */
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

export function hasPermission(user, module, action = 'view') {
  if (!user) return false

  // Technician → no UI access
  if (isNoUiRole(user)) return false

  // Admin / Manager → full access
  if (FULL_ACCESS_ROLES.includes(user.role)) return true

  // Project manager → projects module only (no delete)
  if (user.role === PROJECT_MANAGER_ROLE) {
    if (module !== 'projects') return false
    if (action === 'delete') return false
    return action === 'view' || action === 'create' || action === 'edit'
  }

  // Module quản trị / nhân sự / hệ thống — office & sale không được cấp
  if (user.role === 'office') {
    if (RESTRICTED_ADMIN_MODULE_SET.has(module)) return false
    return action === 'view'
  }

  // Sale → view everywhere + create/edit in projects; no user management
  if (user.role === 'sale') {
    if (RESTRICTED_ADMIN_MODULE_SET.has(module)) return false
    if (action === 'view') return true
    if (module === 'projects') return action === 'create' || action === 'edit'
    return false
  }

  // Custom / other roles → check JSON permissions stored at login
  const modulePerms = user.permissions?.[module]
  if (!modulePerms || typeof modulePerms !== 'object') return false
  return modulePerms[action] === true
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

  // Admin / Manager → full access
  if (FULL_ACCESS_ROLES.includes(user.role)) return true

  // Project manager → projects only
  if (user.role === PROJECT_MANAGER_ROLE) {
    return pathname.startsWith('/projects')
  }

  // Office & Sale → can access all paths except admin / HR / hệ thống
  if (user.role === 'office' || user.role === 'sale') {
    const module = resolveModuleForPath(pathname)
    if (module && RESTRICTED_ADMIN_MODULE_SET.has(module)) return false
    return true
  }

  // Custom / other roles → module-based check
  if (pathname.startsWith('/projects')) {
    return hasPermission(user, 'projects', 'view')
  }
  const module = resolveModuleForPath(pathname)
  if (!module) return true
  return canViewModule(user, module)
}

export function filterMenuItems(items, user) {
  if (!user) return []

  // Technician → no menu at all
  if (isNoUiRole(user)) return []

  // Admin / Manager → full menu (filter handled in AppLayout for users/backup visibility)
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
