/**
 * Phân quyền UI module dự án — kết hợp ma trận Role + phân công dự án.
 */
import { hasPermission, isProjectManagerRole } from '../../utils/permissions'

/** Dự án đã kết thúc — không cho phép chỉnh sửa với role project_manager */
const LOCKED_STATUSES = ['accepted', 'closed']

const isProjectLocked = (project) =>
  project != null && LOCKED_STATUSES.includes(project.status)

export function resolveProjectAccess(user, projectAssignments = [], project = null) {
  if (!user) {
    return { role: 'none', canEditProject: false, canManageTeam: false, canDeleteProject: false, isObserver: true }
  }

  const canEditByRole = hasPermission(user, 'projects', 'edit')
  const canDeleteByRole = hasPermission(user, 'projects', 'delete')
  const canViewByRole = hasPermission(user, 'projects', 'view')

  // Admin/manager (và role khác) — tuân theo ma trận Phân quyền chi tiết
  if (user.role === 'admin' || user.role === 'manager') {
    return {
      role: 'admin',
      canEditProject: canEditByRole,
      canManageTeam: canEditByRole,
      canDeleteProject: canDeleteByRole,
      isObserver: !canEditByRole,
    }
  }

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

  if (project?.project_manager === user.id) {
    if (isProjectLocked(project)) {
      return { role: 'manager', canEditProject: false, canManageTeam: false, canDeleteProject: false, isObserver: true }
    }
    return {
      role: 'manager',
      canEditProject: true,
      canManageTeam: true,
      canDeleteProject: canDeleteByRole,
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
      canDeleteProject: canDeleteByRole,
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
