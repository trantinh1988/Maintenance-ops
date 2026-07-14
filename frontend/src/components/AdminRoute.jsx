import { Navigate, useLocation } from 'react-router-dom'
import { useAuthStore } from '../store/authStore'
import { canAccessPath, getDefaultRoute } from '../utils/permissions'

/**
 * Guard theo ma trận phân quyền (không hardcode admin/manager).
 * Dùng cho HR / Hệ thống và mọi route cần kiểm tra module.
 */
const AdminRoute = ({ children }) => {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)
  const user = useAuthStore((state) => state.user)
  const location = useLocation()

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />
  }

  if (!canAccessPath(user, location.pathname)) {
    return <Navigate to={getDefaultRoute(user)} replace />
  }

  return children
}

export default AdminRoute
