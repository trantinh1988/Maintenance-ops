/** Ma trận quyền mặc định — đồng bộ với backend role_permissions.py */

const MODULE_ACTIONS = {
  dashboard: ['view'],
  projects: ['view', 'create', 'edit', 'delete'],
  buildings: ['view', 'create', 'edit', 'delete'],
  equipment: ['view', 'create', 'edit', 'delete'],
  maintenance: ['view', 'create', 'edit', 'delete'],
  incidents: ['view', 'create', 'edit', 'delete'],
  assignments: ['view', 'create', 'edit', 'delete'],
  reports: ['view'],
  users_admin: ['view', 'create', 'edit', 'delete'],
  users_employee: ['view', 'create', 'edit', 'delete'],
}

function buildModulePermissions(enabledSet) {
  const perms = {}
  Object.entries(MODULE_ACTIONS).forEach(([module, actions]) => {
    perms[module] = {}
    actions.forEach((action) => {
      perms[module][action] = enabledSet.has(`${module}:${action}`)
    })
  })
  return perms
}

export function fullPermissions() {
  const enabled = new Set()
  Object.entries(MODULE_ACTIONS).forEach(([module, actions]) => {
    actions.forEach((action) => enabled.add(`${module}:${action}`))
  })
  return buildModulePermissions(enabled)
}

export function projectManagerPermissions() {
  const enabled = new Set(['projects:view', 'projects:create', 'projects:edit'])
  return buildModulePermissions(enabled)
}

export const SYSTEM_ROLE_DEFAULTS = [
  {
    code: 'admin',
    name: 'Quản trị viên',
    description: 'Quyền quản trị cao nhất',
    color: 'red',
    permissions: fullPermissions(),
  },
  {
    code: 'manager',
    name: 'Quản lý',
    description: 'Quyền quản lý và phân công công việc',
    color: 'orange',
    permissions: fullPermissions(),
  },
  {
    code: 'technician',
    name: 'Kỹ thuật viên',
    description: 'Quyền thực hiện công việc bảo trì',
    color: 'blue',
    permissions: {},
  },
  {
    code: 'project_manager',
    name: 'Quản lý dự án',
    description: 'Chỉ truy cập module Quản lý Dự Án',
    color: 'purple',
    permissions: projectManagerPermissions(),
  },
]

export function mergeSystemRoles(apiRoles = []) {
  const colorMap = { admin: 'red', manager: 'orange', technician: 'blue', project_manager: 'purple' }
  const byCode = new Map((apiRoles || []).map((role) => [role.code, role]))
  SYSTEM_ROLE_DEFAULTS.forEach((fallback) => {
    if (!byCode.has(fallback.code)) {
      byCode.set(fallback.code, { ...fallback, id: fallback.code, status: 'active' })
    }
  })
  return Array.from(byCode.values()).map((role) => ({
    ...role,
    color: colorMap[role.code] || role.color || 'default',
  }))
}

/** Vai trò tab "Nhân viên" — đồng bộ Users.jsx EMPLOYEE_ROLES */
export const EMPLOYEE_TAB_ROLES = ['technician']

export function isEmployeeTabRole(roleCode) {
  return EMPLOYEE_TAB_ROLES.includes(roleCode)
}

/** Kỹ thuật viên đang hoạt động — dùng cho dropdown phân công bảo trì/điều phối */
export function isTechnicianUser(user) {
  return Boolean(user && isEmployeeTabRole(user.role) && user.status === 'active')
}

export function filterTechnicianUsers(users = []) {
  return (users || []).filter(isTechnicianUser)
}

export function permissionsForRoleCode(roleCode, roleRecord) {
  if (roleCode === 'admin' || roleCode === 'manager') {
    return fullPermissions()
  }
  if (roleCode === 'project_manager') {
    return roleRecord?.permissions && Object.keys(roleRecord.permissions).length > 0
      ? roleRecord.permissions
      : projectManagerPermissions()
  }
  return roleRecord?.permissions || {}
}
