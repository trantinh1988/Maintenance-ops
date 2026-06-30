import { Navigate, useLocation } from 'react-router-dom'
import { useAuthStore } from '../store/authStore'
import { canAccessPath, getDefaultRoute } from '../utils/permissions'

const PermissionRoute = ({ children }) => {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)
  const hasHydrated = useAuthStore((state) => state._hasHydrated)
  const user = useAuthStore((state) => state.user)
  const location = useLocation()

  if (!hasHydrated) {
    return null
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />
  }

  if (!canAccessPath(user, location.pathname)) {
    return <Navigate to={getDefaultRoute(user)} replace />
  }

  return children
}

export default PermissionRoute
