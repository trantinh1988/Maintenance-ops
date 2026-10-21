import { Navigate, useLocation } from 'react-router-dom'
import { useAuthStore } from '../store/authStore'

const ProtectedRoute = ({ children }) => {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)
  const hasHydrated = useAuthStore((state) => state._hasHydrated)
  const location = useLocation()

  // Don't redirect until Zustand has finished restoring state from sessionStorage.
  // Without this check, the brief window where isAuthenticated=false during rehydration
  // would cause a redirect to /login on every F5.
  if (!hasHydrated) {
    return null
  }

  if (!isAuthenticated) {
    const from = `${location.pathname}${location.search}${location.hash}`
    return <Navigate to="/login" replace state={{ from }} />
  }

  return children
}

export default ProtectedRoute
