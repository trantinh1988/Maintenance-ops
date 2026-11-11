import { useEffect, useRef, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { message } from 'antd'
import { useAuthStore } from '../store/authStore'

const INACTIVITY_TIMEOUT = 8 * 60 * 60 * 1000 // 8 tiếng (milliseconds)
const WARNING_TIME = 30 * 60 * 1000 // 30 phút trước khi logout (để hiển thị cảnh báo)

const useAutoLogout = () => {
  const navigate = useNavigate()
  const logout = useAuthStore((state) => state.logout)
  // «Duy trì đăng nhập»: không tự đăng xuất khi không thao tác (hạn phiên do refresh token quyết định).
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated && !state.remember)
  const timeoutRef = useRef(null)
  const warningTimeoutRef = useRef(null)
  const warningShownRef = useRef(false)

  const resetTimer = useCallback(() => {
    // Clear existing timers
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current)
      timeoutRef.current = null
    }
    if (warningTimeoutRef.current) {
      clearTimeout(warningTimeoutRef.current)
      warningTimeoutRef.current = null
    }
    warningShownRef.current = false

    // Only set timers if user is authenticated
    if (!isAuthenticated) {
      return
    }

    // Set warning timer (7.5 tiếng - 30 phút trước khi logout)
    warningTimeoutRef.current = setTimeout(() => {
      const currentAuth = useAuthStore.getState().isAuthenticated && !useAuthStore.getState().remember
      if (currentAuth && !warningShownRef.current) {
        warningShownRef.current = true
        message.warning('Bạn sẽ bị đăng xuất sau 30 phút nữa do không có hoạt động', 5)
      }
    }, INACTIVITY_TIMEOUT - WARNING_TIME)

    // Set logout timer (8 tiếng)
    timeoutRef.current = setTimeout(() => {
      const currentAuth = useAuthStore.getState().isAuthenticated && !useAuthStore.getState().remember
      if (currentAuth) {
        message.error('Phiên đăng nhập đã hết hạn do không có hoạt động. Vui lòng đăng nhập lại.')
        logout()
        navigate('/login')
      }
    }, INACTIVITY_TIMEOUT)
  }, [isAuthenticated, logout, navigate])

  useEffect(() => {
    // Only set up activity tracking if user is authenticated
    if (!isAuthenticated) {
      // Clear timers if user is not authenticated
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current)
        timeoutRef.current = null
      }
      if (warningTimeoutRef.current) {
        clearTimeout(warningTimeoutRef.current)
        warningTimeoutRef.current = null
      }
      warningShownRef.current = false
      return
    }

    // Reset timer on initial mount
    resetTimer()

    // List of events to track user activity
    const events = [
      'mousedown',
      'mousemove',
      'keypress',
      'scroll',
      'touchstart',
      'click',
    ]

    // Add event listeners
    const handleActivity = () => {
      resetTimer()
    }

    events.forEach((event) => {
      document.addEventListener(event, handleActivity, true)
    })

    // Cleanup function
    return () => {
      events.forEach((event) => {
        document.removeEventListener(event, handleActivity, true)
      })
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current)
        timeoutRef.current = null
      }
      if (warningTimeoutRef.current) {
        clearTimeout(warningTimeoutRef.current)
        warningTimeoutRef.current = null
      }
    }
  }, [isAuthenticated, resetTimer])
}

export default useAutoLogout
