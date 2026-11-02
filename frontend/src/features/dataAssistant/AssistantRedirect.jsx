import { Navigate } from 'react-router-dom'
import { useAuthStore } from '../../store/authStore'
import { getDefaultRoute } from '../../utils/permissions'

/** /assistant: mở drawer Trợ lý tra cứu trên trang mặc định của người dùng (AppLayout đọc ?assistant=1). */
export default function AssistantRedirect() {
  const user = useAuthStore((state) => state.user)
  const target = getDefaultRoute(user)
  const join = target.includes('?') ? '&' : '?'
  return <Navigate to={`${target}${join}assistant=1`} replace />
}
