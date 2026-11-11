import { Navigate, useLocation } from 'react-router-dom'
import { useAuthStore } from '../store/authStore'
import ForcePasswordChangeModal from './auth/ForcePasswordChangeModal'

const ProtectedRoute = ({ children }) => {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)
  const hasHydrated = useAuthStore((state) => state._hasHydrated)
  const mustChangePassword = useAuthStore((state) => state.mustChangePassword)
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

  // Mật khẩu được cấp (Quên mật khẩu / admin đặt): đổi xong mới dựng app (backend cũng chặn API).
  if (mustChangePassword) {
    return (
      <div style={{ minHeight: '100vh', background: 'var(--app-bg-layout)' }}>
        <ForcePasswordChangeModal />
      </div>
    )
  }

  return children
}

export default ProtectedRoute
