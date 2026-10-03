import { useEffect } from 'react'
import { useAuthStore } from '../../store/authStore'
import { writeToolDraft } from '../../utils/toolDraft'

/** Ghi lại thông số công cụ của đúng user đang đăng nhập. */
export function useSaveToolDraft(slice, value) {
  const userId = useAuthStore((state) => state.user?.id)
  const serialized = JSON.stringify(value)
  useEffect(() => {
    if (userId == null) return
    writeToolDraft(userId, slice, JSON.parse(serialized))
  }, [userId, slice, serialized])
}
