/**
 * Ma trận quyền mặc định — tự derive từ moduleConfig / navigationConfig
 * Thêm module mới: chỉ cần cập nhật NAVIGATION_TREE trong navigationConfig.js
 * (+ MODULE_ACTIONS backend).
 */
import { MODULE_ACTIONS, ADMIN_ONLY_MODULES } from './moduleConfig'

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
  const enabled = new Set([
    'construction_overview:view',
    'projects:view',
    'projects:create',
    'projects:edit',
    'assignments_construction:view',
    'assignments_construction:create',
    'assignments_construction:edit',
    'resources_operation:view',
    'resources_operation:create',
    'resources_operation:edit',
    'resources_technical:view',
    'resources_technical:create',
    'resources_technical:edit',
    'resources_system:view',
    'resources_system:create',
    'resources_system:edit',
  ])
  return buildModulePermissions(enabled)
}

const RESTRICTED_ADMIN_MODULES = new Set(ADMIN_ONLY_MODULES)

export function officePermissions() {
  const enabled = new Set()
  Object.entries(MODULE_ACTIONS).forEach(([module, actions]) => {
    if (RESTRICTED_ADMIN_MODULES.has(module)) return
    if (actions.includes('view')) enabled.add(`${module}:view`)
  })
  enabled.add('tasks:view_all')
  return buildModulePermissions(enabled)
}

export function salePermissions() {
  const enabled = new Set()
  Object.entries(MODULE_ACTIONS).forEach(([module, actions]) => {
    if (RESTRICTED_ADMIN_MODULES.has(module)) return
    if (actions.includes('view')) enabled.add(`${module}:view`)
  })
  enabled.add('projects:create')
  enabled.add('projects:edit')
  enabled.add('tasks:view_all')
  return buildModulePermissions(enabled)
}

export function warehouseKeeperPermissions() {
  const enabled = new Set([
    'dashboard:view',
    'materials:view',
    'materials:create',
    'materials:edit',
    'materials:delete',
  ])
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
    // Xóa ảnh hiện trường (tasks.delete) mặc định chỉ admin
    permissions: (() => {
      const perms = fullPermissions()
      if (perms.tasks) perms.tasks.delete = false
      return perms
    })(),
  },
  {
    code: 'technician',
    name: 'Kỹ thuật viên',
    description: 'Khi được cấp quyền: chỉ thấy Bảo trì, Sự cố, Sửa chữa, Hạng mục nhỏ, Dự án mình phụ trách',
    color: 'blue',
    permissions: {},
  },
  {
    code: 'project_manager',
    name: 'Quản lý dự án',
    description: 'Chỉ truy cập Dự án / Hạng mục nhỏ được phân công (Người phụ trách)',
    color: 'purple',
    permissions: projectManagerPermissions(),
  },
  {
    code: 'office',
    name: 'Văn phòng',
    description: 'Xem toàn bộ hệ thống, không chỉnh sửa hay xóa',
    color: 'cyan',
    permissions: officePermissions(),
  },
  {
    code: 'sale',
    name: 'Kinh doanh',
    description: 'Xem toàn bộ; tạo và chỉnh sửa dự án',
    color: 'green',
    permissions: salePermissions(),
  },
  {
    code: 'warehouse_keeper',
    name: 'Thủ kho',
    description: 'Quản lý công cụ - dụng cụ kho: xuất / nhập / điều động thiết bị',
    color: 'gold',
    permissions: warehouseKeeperPermissions(),
  },
]

export function mergeSystemRoles(apiRoles = []) {
  const colorMap = {
    admin: 'red',
    manager: 'orange',
    technician: 'blue',
    project_manager: 'purple',
    office: 'cyan',
    sale: 'green',
    warehouse_keeper: 'gold',
  }
  const byCode = new Map((apiRoles || []).map((role) => [role.code, role]))
  SYSTEM_ROLE_DEFAULTS.forEach((fallback) => {
    if (!byCode.has(fallback.code)) {
      // id giả = code: chưa persist DB — handleRoleSave sẽ POST khi lưu
      byCode.set(fallback.code, {
        ...fallback,
        id: fallback.code,
        status: 'active',
        _synthetic: true,
      })
    }
  })
  return Array.from(byCode.values()).map((role) => ({
    ...role,
    color: colorMap[role.code] || role.color || 'default',
  }))
}

/**
 * Vai trò tab "Nhân viên" (Quản lý nhân sự).
 * Chỉ technician — tài khoản tạo từ tab "Quản trị" (mọi role khác) không được
 * coi là hồ sơ nhân sự / đồng bộ sang trang Nhân viên hay chấm công.
 */
export const EMPLOYEE_TAB_ROLES = ['technician']

export function isEmployeeTabRole(roleCode) {
  return EMPLOYEE_TAB_ROLES.includes(roleCode)
}

/** Tài khoản đăng nhập UI từ tab Quản trị (mọi role trừ hồ sơ nhân viên). */
export function isAdminTabRole(roleCode) {
  return Boolean(roleCode) && !isEmployeeTabRole(roleCode)
}

/**
 * Hồ sơ nhân viên (có mã NV) ở trang Nhân viên.
 * Tài khoản tạo từ Quản trị rồi gán vai trò Kỹ thuật viên không có mã NV,
 * nên vẫn hiện ở danh sách Quản trị.
 */
export function isEmployeeProfile(user) {
  return Boolean(
    user &&
    isEmployeeTabRole(user.role) &&
    String(user.employee_code || '').trim(),
  )
}

export function filterEmployeeTabUsers(users = []) {
  return (users || []).filter(isEmployeeProfile)
}

export function filterAdminTabUsers(users = []) {
  return (users || []).filter((u) => u && !isEmployeeProfile(u))
}

/**
 * Người phụ trách (Bảo trì / Sự cố / Sửa chữa / Hạng mục nhỏ / Bảo hành).
 * Là một nhân viên: mọi hồ sơ có mã NV đang làm việc. Tài khoản đăng nhập không có trong danh sách;
 * nếu API nhận tài khoản thì backend tự quy về hồ sơ nhân viên đã liên kết (User.staff_profile).
 */
export function filterLeaderUsers(users = []) {
  return (users || [])
    .filter((u) => isEmployeeProfile(u) && u.status === 'active' && !u.is_terminated)
    .sort((a, b) => String(a.full_name || '').localeCompare(String(b.full_name || ''), 'vi'))
}

/** Hồ sơ kỹ thuật viên đang hoạt động — dropdown phân công theo ngày, không gồm tài khoản Quản trị. */
export function isTechnicianUser(user) {
  return Boolean(user && isEmployeeProfile(user) && user.status === 'active')
}

export function filterTechnicianUsers(users = []) {
  return (users || []).filter(isTechnicianUser)
}

/** Phòng ban được phép phân công công việc kỹ thuật/thi công (lowercase để so sánh không phân biệt hoa thường) */
const TECH_DEPARTMENTS = ['kỹ thuật', 'đội ngoài']

/**
 * Nhân viên hợp lệ để phân công theo ngày (Bảo trì / Sửa chữa / Hạng mục nhỏ / Dự án):
 * - Hồ sơ nhân viên có mã NV (không lấy tài khoản tab Quản trị)
 * - Thuộc phòng ban "Kỹ thuật" hoặc "Đội ngoài"
 * - Đang hoạt động, chưa nghỉ việc
 * Tài khoản Quản trị chỉ dùng cho ô Người phụ trách.
 */
export function filterTechDepartmentUsers(users = []) {
  return (users || []).filter(
    (u) =>
      isEmployeeProfile(u) &&
      u.status === 'active' &&
      !u.is_terminated &&
      TECH_DEPARTMENTS.includes(u.department?.toLowerCase?.().trim())
  )
}

export function permissionsForRoleCode(roleCode, roleRecord) {
  // Bản ghi Role từ tab Vai trò là nguồn sự thật (kể cả ma trận rỗng)
  if (roleRecord && typeof roleRecord.permissions === 'object') {
    return roleRecord.permissions
  }
  if (roleCode === 'admin' || roleCode === 'manager') {
    return fullPermissions()
  }
  if (roleCode === 'project_manager') {
    return projectManagerPermissions()
  }
  if (roleCode === 'office') {
    return officePermissions()
  }
  if (roleCode === 'sale') {
    return salePermissions()
  }
  if (roleCode === 'warehouse_keeper') {
    return warehouseKeeperPermissions()
  }
  return {}
}
