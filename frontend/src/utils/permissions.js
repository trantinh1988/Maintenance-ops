/**
 * Shared UI permission helpers (uses User.permissions JSON from login/API).
 */

export const PROJECT_MANAGER_ROLE = 'project_manager'

export const MODULE_MENU_MAP = {
  '/': 'dashboard',
  '/projects': 'projects',
  '/buildings': 'buildings',
  '/buildings/list': 'buildings',
  '/equipment': 'equipment',
  '/maintenance': 'maintenance',
  '/maintenance/projects': 'maintenance',
  '/maintenance/history': 'maintenance',
  '/maintenance/reports': 'maintenance',
  '/maintenance/warranty-projects': 'maintenance',
  '/incidents': 'incidents',
  '/incidents-repairs': 'incidents',
  '/repairs': 'incidents',
  '/repairs/revenue': 'incidents',
  '/assignments': 'assignments',
  '/assignments/add': 'assignments',
  '/assignments/list': 'assignments',
  '/assignments/construction': 'assignments',
  '/reports': 'reports',
  '/reports/employee': 'reports',
  '/users': 'users_admin',
  '/backup': 'users_admin',
}

export function isProjectManagerRole(user) {
  return user?.role === PROJECT_MANAGER_ROLE
}

export function isAdminRole(user) {
  return user?.role === 'admin'
}

export function hasPermission(user, module, action = 'view') {
  if (!user) return false
  if (user.role === 'admin' || user.role === 'manager') return true
  if (user.role === PROJECT_MANAGER_ROLE) {
    if (module !== 'projects') return false
    if (action === 'delete') return false
    return action === 'view' || action === 'create' || action === 'edit'
  }
  const modulePerms = user.permissions?.[module]
  if (!modulePerms || typeof modulePerms !== 'object') {
    if (user.role === 'manager' || user.role === 'technician') {
      return true
    }
    return false
  }
  return modulePerms[action] === true
}

export function canViewModule(user, module) {
  return hasPermission(user, module, 'view')
}

export function getDefaultRoute(user) {
  if (isProjectManagerRole(user)) return '/projects'
  return '/'
}

export function resolveModuleForPath(pathname) {
  if (!pathname) return null
  if (MODULE_MENU_MAP[pathname]) return MODULE_MENU_MAP[pathname]
  const entries = Object.entries(MODULE_MENU_MAP).sort((a, b) => b[0].length - a[0].length)
  for (const [prefix, module] of entries) {
    if (pathname === prefix || pathname.startsWith(`${prefix}/`)) {
      return module
    }
  }
  return null
}

export function canAccessPath(user, pathname) {
  if (!user) return false
  if (user.role === 'admin' || user.role === 'manager' || user.role === 'technician') {
    return true
  }
  if (pathname.startsWith('/projects')) {
    return hasPermission(user, 'projects', 'view')
  }
  const module = resolveModuleForPath(pathname)
  if (!module) return true
  return canViewModule(user, module)
}

export function filterMenuItems(items, user) {
  if (!user || user.role === 'admin' || user.role === 'manager' || user.role === 'technician') {
    return items
  }
  return items
    .map((item) => {
      if (item.children) {
        const children = filterMenuItems(item.children, user)
        if (children.length === 0) return null
        return { ...item, children }
      }
      const module = MODULE_MENU_MAP[item.key]
      if (!module) return item
      return canViewModule(user, module) ? item : null
    })
    .filter(Boolean)
}
