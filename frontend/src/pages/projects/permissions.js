/**
 * Phân quyền cơ bản trên UI module dự án (không thay đổi auth hệ thống).
 */
import { isProjectManagerRole } from '../../utils/permissions'

export function resolveProjectAccess(user, projectAssignments = [], project = null) {
  if (!user) {
    return { role: 'none', canEditProject: false, canManageTeam: false, canDeleteProject: false, isObserver: true }
  }

  if (user.role === 'admin' || user.role === 'manager') {
    return { role: 'admin', canEditProject: true, canManageTeam: true, canDeleteProject: true, isObserver: false }
  }

  if (isProjectManagerRole(user)) {
    return {
      role: 'manager',
      canEditProject: true,
      canManageTeam: true,
      canDeleteProject: false,
      isObserver: false,
    }
  }

  if (project?.project_manager === user.id) {
    return { role: 'manager', canEditProject: true, canManageTeam: true, canDeleteProject: false, isObserver: false }
  }

  const mine = (projectAssignments || []).find(
    (a) => a.user === user.id && a.status === 'active'
  )

  if (!mine) {
    return { role: 'none', canEditProject: false, canManageTeam: false, canDeleteProject: false, isObserver: true }
  }

  if (
    mine.role === 'manager' ||
    mine.role === 'chief_commander' ||
    mine.role === 'deputy_commander' ||
    mine.role === 'supervisor'
  ) {
    return { role: 'manager', canEditProject: true, canManageTeam: true, canDeleteProject: false, isObserver: false }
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
