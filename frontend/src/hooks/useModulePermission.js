import { useMemo } from 'react'
import { useAuthStore } from '../store/authStore'
import { getModuleActions, hasPermission } from '../utils/permissions'

/**
 * Quyền CRUD theo module từ ma trận "Phân quyền chi tiết".
 * @param {string} moduleKey - vd: 'projects', 'buildings', 'hr_employees'
 */
export function useModulePermission(moduleKey) {
  const user = useAuthStore((s) => s.user)

  return useMemo(() => {
    const actions = getModuleActions(user, moduleKey)
    return {
      user,
      canView: actions.view === true,
      canCreate: actions.create === true,
      canEdit: actions.edit === true,
      canDelete: actions.delete === true,
      has: (action) => hasPermission(user, moduleKey, action),
    }
  }, [user, moduleKey])
}

export default useModulePermission
