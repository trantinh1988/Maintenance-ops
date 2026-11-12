/**
 * Phân quyền UI module dự án — kết hợp ma trận Role + phân công dự án.
 *
 * Ưu tiên:
 * 1. Ma trận "Phân quyền chi tiết" (projects:edit/delete) — áp dụng cho mọi role
 *    trừ project_manager (scoped theo phân công).
 * 2. Phân công trên từng dự án (PM / team role) — cho user chỉ có view hoặc không có quyền ma trận.
 */
import { hasPermission, isProjectManagerRole } from '../../utils/permissions'

/** Dự án đã kết thúc — không cho phép chỉnh sửa với role project_manager */
const LOCKED_STATUSES = ['accepted', 'closed']

const isProjectLocked = (project) =>
  project != null && LOCKED_STATUSES.includes(project.status)

/** Người dùng là Phụ trách dự án (tài khoản hoặc hồ sơ nhân viên đã liên kết) */
export function isProjectLead(user, project) {
  const lead = Number(project?.project_manager)
  if (!user || !lead) return false
  return [user.id, user.staff_profile].filter(Boolean).map(Number).includes(lead)
}

export function resolveProjectAccess(user, projectAssignments = [], project = null) {
  if (!user) {
    return { role: 'none', canEditProject: false, canManageTeam: false, canDeleteProject: false, isObserver: true }
  }

  const canEditByRole = hasPermission(user, 'projects', 'edit')
  const canDeleteByRole = hasPermission(user, 'projects', 'delete')
  const canViewByRole = hasPermission(user, 'projects', 'view')

  // project_manager: theo ma trận + khóa dự án đã nghiệm thu/đóng
  if (isProjectManagerRole(user)) {
    if (!canViewByRole && !canEditByRole) {
      return { role: 'none', canEditProject: false, canManageTeam: false, canDeleteProject: false, isObserver: true }
    }
    if (isProjectLocked(project)) {
      return { role: 'manager', canEditProject: false, canManageTeam: false, canDeleteProject: false, isObserver: true }
    }
    return {
      role: 'manager',
      canEditProject: canEditByRole,
      canManageTeam: canEditByRole,
      canDeleteProject: canDeleteByRole,
      isObserver: !canEditByRole,
    }
  }

  // admin / manager / hr / custom role: ma trận edit|delete → quyền toàn cục
  // (không phụ thuộc phân công dự án — sửa bug mất Edit khi đã cấp full quyền)
  if (canEditByRole || canDeleteByRole) {
    return {
      role: 'admin',
      canEditProject: canEditByRole,
      canManageTeam: canEditByRole,
      canDeleteProject: canDeleteByRole,
      isObserver: !canEditByRole,
    }
  }

  // Chỉ view (hoặc chưa có quyền ma trận): theo phân công trên dự án.
  // Phụ trách dự án lưu hồ sơ nhân viên → so cả tài khoản lẫn hồ sơ liên kết (khớp backend is_project_lead)
  if (isProjectLead(user, project)) {
    if (isProjectLocked(project)) {
      return { role: 'manager', canEditProject: false, canManageTeam: false, canDeleteProject: false, isObserver: true }
    }
    return {
      role: 'manager',
      canEditProject: true,
      canManageTeam: true,
      canDeleteProject: false,
      isObserver: false,
    }
  }

  const mine = (projectAssignments || []).find(
    (a) => a.user === user.id && a.status === 'active'
  )

  if (!mine) {
    return {
      role: 'none',
      canEditProject: false,
      canManageTeam: false,
      canDeleteProject: false,
      isObserver: !canViewByRole,
    }
  }

  if (
    mine.role === 'manager' ||
    mine.role === 'chief_commander' ||
    mine.role === 'deputy_commander' ||
    mine.role === 'supervisor'
  ) {
    return {
      role: 'manager',
      canEditProject: true,
      canManageTeam: true,
      canDeleteProject: false,
      isObserver: false,
    }
  }

  return { role: 'member', canEditProject: false, canManageTeam: false, canDeleteProject: false, isObserver: false }
}

export function canEditTask(access, task, userId) {
  if (!access || access.isObserver) return false
  if (access.canEditProject) return true
  if (access.role === 'member') {
    return (task.assignments || []).some((a) => a.user === userId)
  }
  return false
}

export function canCreateTask(access) {
  if (!access || access.isObserver) return false
  return access.canEditProject || access.role === 'member' || access.role === 'manager'
}
