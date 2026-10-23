import dayjs from 'dayjs'
import { PERMISSION_MATRIX_MODULES } from '../../utils/moduleConfig'
import { SYSTEM_ROLE_DEFAULTS, isEmployeeProfile, isEmployeeTabRole } from '../../utils/rolePermissions'

export const SYSTEM_ROLE_CODES = new Set(SYSTEM_ROLE_DEFAULTS.map((role) => role.code))

export function fold(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
}

export function isSystemRole(roleOrCode) {
  const code = typeof roleOrCode === 'string' ? roleOrCode : roleOrCode?.code
  return SYSTEM_ROLE_CODES.has(code)
}

export function permissionStats(permissions) {
  let granted = 0
  let total = 0
  PERMISSION_MATRIX_MODULES.forEach((mod) => {
    const actions = permissions?.[mod.key] || {}
    ;(mod.permissions || []).forEach((action) => {
      total += 1
      if (actions[action]) granted += 1
    })
  })
  return { granted, total }
}

/** Vai trò (trừ Kỹ thuật viên) chưa được cấp quyền nào. */
export function roleMissingPermissions(role) {
  if (!role || role.code === 'technician') return false
  return permissionStats(role.permissions).granted === 0
}

export function roleUsage(users, code) {
  let accounts = 0
  let employees = 0
  ;(users || []).forEach((user) => {
    if (!user || user.role !== code) return
    if (isEmployeeTabRole(user.role)) employees += 1
    else accounts += 1
  })
  return { accounts, employees, total: accounts + employees }
}

export function sortRoles(roles = []) {
  const order = SYSTEM_ROLE_DEFAULTS.map((role) => role.code)
  return [...roles].sort((a, b) => {
    const ai = order.indexOf(a.code)
    const bi = order.indexOf(b.code)
    if (ai === -1 && bi === -1) return (a.name || '').localeCompare(b.name || '', 'vi')
    if (ai === -1) return 1
    if (bi === -1) return -1
    return ai - bi
  })
}

export function formatLastLogin(value) {
  if (!value) return ''
  const at = dayjs(value)
  if (!at.isValid()) return ''
  const today = dayjs().startOf('day')
  if (at.isSame(today, 'day')) return `Hôm nay ${at.format('HH:mm')}`
  if (at.isSame(today.subtract(1, 'day'), 'day')) return `Hôm qua ${at.format('HH:mm')}`
  return at.format('DD/MM/YYYY HH:mm')
}

export function selfAccountBlock(user, currentUserId) {
  if (user?.id == null || currentUserId == null) return ''
  if (String(user.id) === String(currentUserId)) {
    return 'Không thể xóa hoặc ngừng tài khoản đang đăng nhập'
  }
  return ''
}

export function lastActiveAdminBlock(user, adminUsers) {
  if (!user || user.role !== 'admin' || user.status !== 'active') return ''
  const others = (adminUsers || []).filter(
    (item) => item.role === 'admin' && item.status === 'active' && item.id !== user.id,
  )
  if (!others.length) return 'Cần giữ ít nhất một quản trị viên đang hoạt động'
  return ''
}

export function accountActionBlock(user, adminUsers, currentUserId) {
  return selfAccountBlock(user, currentUserId) || lastActiveAdminBlock(user, adminUsers)
}

export function roleDeleteBlockReason(role, users) {
  if (!role) return 'Không tìm thấy vai trò'
  if (isSystemRole(role)) return 'Vai trò hệ thống được giữ lại để đăng nhập và phân quyền'
  const usage = roleUsage(users, role.code)
  if (usage.total > 0) {
    const parts = []
    if (usage.accounts) parts.push(`${usage.accounts} tài khoản đăng nhập`)
    if (usage.employees) parts.push(`${usage.employees} hồ sơ nhân viên`)
    return `Đang được dùng bởi ${parts.join(' và ')}`
  }
  return ''
}

export const EMPTY_ADMIN_FILTERS = {
  query: '',
  role: '',
  status: '',
  department: '',
  neverLogin: false,
  unlinked: false,
}

export function filterAdminUsers(users, filters = {}) {
  const query = fold(filters.query)
  return (users || []).filter((user) => {
    if (filters.role && user.role !== filters.role) return false
    if (filters.status && user.status !== filters.status) return false
    if (filters.neverLogin && user.last_login) return false
    if (filters.unlinked && user.staff_profile) return false
    if (filters.department && (user.department || '') !== filters.department) return false
    if (!query) return true
    const haystack = fold([
      user.full_name,
      user.username,
      user.phone,
      user.department,
      user.email,
      user.staff_profile_detail?.employee_code,
    ].join(' '))
    return haystack.includes(query)
  })
}

export function filterRoles(roles, users, filters = {}) {
  const query = fold(filters.query)
  return sortRoles(roles).filter((role) => {
    if (filters.kind === 'system' && !isSystemRole(role)) return false
    if (filters.kind === 'custom' && isSystemRole(role)) return false
    if (filters.status && (role.status || 'active') !== filters.status) return false
    if (filters.access === 'closed' && !roleMissingPermissions(role)) return false
    const usage = roleUsage(users, role.code)
    if (filters.usage === 'used' && usage.total === 0) return false
    if (filters.usage === 'empty' && usage.total > 0) return false
    if (!query) return true
    return fold([role.code, role.name, role.description].join(' ')).includes(query)
  })
}

/**
 * Hồ sơ nhân viên (có mã NV, chưa nghỉ việc) để gắn với một tài khoản đăng nhập.
 * Hồ sơ đã gắn tài khoản khác vẫn trả về, kèm `linkedTo` để form khóa lựa chọn đó.
 */
export function linkableStaffProfiles(users = [], editingUserId = null) {
  return (users || [])
    .filter((user) => isEmployeeProfile(user) && !user.is_terminated)
    .map((user) => {
      const account = user.login_account
      const linkedTo = account && String(account.id) !== String(editingUserId ?? '') ? account : null
      return { ...user, linkedTo }
    })
    .sort((a, b) => String(a.full_name).localeCompare(String(b.full_name), 'vi'))
}
