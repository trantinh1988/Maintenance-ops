import { Navigate } from 'react-router-dom'
import { useAuthStore } from '../store/authStore'

const AdminRoute = ({ children }) => {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)
  const userRole = useAuthStore((state) => state.user?.role)

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />
  }

  if (userRole !== 'admin' && userRole !== 'manager') {
    return <Navigate to="/" replace />
  }

  return children
}

export default AdminRoute
