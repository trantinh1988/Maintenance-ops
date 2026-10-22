import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import api, { cancelAllPendingRequests } from '../utils/api'
import { clearToolDrafts } from '../utils/toolDraft'

const useAuthStore = create(
  persist(
    (set) => ({
      token: null,
      user: null,
      isAuthenticated: false,
      _hasHydrated: false,
      setHasHydrated: (value) => set({ _hasHydrated: value }),

      login: async (username, password) => {
        try {
          console.log('[AuthStore] Attempting login for username:', username)
          cancelAllPendingRequests()
          // Login ưu tiên: không xếp hàng, timeout 25s (nginx auth block ~30s)
          const response = await api.post('/auth/login/', {
            username,
            password,
          }, {
            timeout: 85000,
            skipConcurrencyQueue: true,
          })
          
          console.log('[AuthStore] Login response:', response.status, response.data)
          
          // Custom endpoint returns { access: "...", refresh: "...", user: {...} }
          const { access, refresh, user } = response.data
          
          if (!access) {
            console.error('[AuthStore] No access token in response')
            return {
              success: false,
              message: 'Không nhận được token từ server',
            }
          }
          
          const access_token = access
          
          // Set token in axios default headers
          api.defaults.headers.common['Authorization'] = `Bearer ${access_token}`
          
          // User info is already in response, or create basic user object
          const userInfo = user || {
            username: username,
            full_name: username,
            role: 'user'
          }
          
          set({
            token: access_token,
            refresh_token: refresh,
            user: userInfo,
            isAuthenticated: true,
          })
          
          console.log('[AuthStore] Login successful')
          return { success: true }
        } catch (error) {
          console.error('[AuthStore] Login error:', error)
          console.error('[AuthStore] Error response:', error.response)
          console.error('[AuthStore] Error response data:', error.response?.data)
          console.error('[AuthStore] Error response status:', error.response?.status)
          
          // Xử lý error message chi tiết hơn
          let errorMessage = 'Đăng nhập thất bại'
          
          if (error.response) {
            // Có response từ server
            const status = error.response.status
            const data = error.response.data
            
            if (status === 401) {
              errorMessage = 'Tài khoản đăng nhập không hợp lệ'
            } else if (status === 429) {
              errorMessage = 'Bạn đã thử đăng nhập quá nhiều lần. Vui lòng đợi 1 phút rồi thử lại.'
            } else if (status === 500) {
              errorMessage = data?.detail || data?.message || 'Lỗi server. Vui lòng thử lại sau.'
            } else if (status === 504 || status === 502) {
              errorMessage = 'Server đang quá tải hoặc không phản hồi kịp thời. Vui lòng đợi 1–2 phút rồi thử đăng nhập lại.'
            } else {
              errorMessage = data?.detail || data?.message || `Lỗi: ${status}`
            }
            
            // Nếu là object, stringify
            if (typeof errorMessage === 'object' && errorMessage !== null) {
              errorMessage = JSON.stringify(errorMessage)
            }
          } else if (error.request) {
            // Request được gửi nhưng không có response
            if (error.code === 'ECONNABORTED') {
              errorMessage = 'Server không phản hồi kịp thời. Vui lòng đợi 1–2 phút rồi thử lại.'
            } else {
              errorMessage = 'Không thể kết nối đến server. Vui lòng kiểm tra kết nối mạng.'
            }
          } else {
            // Lỗi khi setup request
            errorMessage = error.message || 'Đăng nhập thất bại'
          }
          
          return {
            success: false,
            message: Array.isArray(errorMessage) ? errorMessage.join(', ') : String(errorMessage),
          }
        }
      },

      logout: async () => {
        // Record logout time before clearing auth
        try {
          // Find the most recent login history without logout_time for current user
          const stored = sessionStorage.getItem('auth-storage')
          if (stored) {
            const parsed = JSON.parse(stored)
            const userId = parsed?.state?.user?.id
            if (userId) {
              // Call API to record logout
              await api.patch('/login-history/record-logout/', {
                user_id: userId
              }).catch(err => {
                // Don't fail logout if history recording fails
                console.warn('Failed to record logout:', err)
              })
            }
          }
        } catch (error) {
          console.warn('Error recording logout:', error)
        }
        
        set({
          token: null,
          user: null,
          isAuthenticated: false,
        })
        delete api.defaults.headers.common['Authorization']
        clearToolDrafts()
        sessionStorage.removeItem('auth-storage')
      },

      setToken: (token) => {
        set({ token, isAuthenticated: !!token })
        if (token) {
          api.defaults.headers.common['Authorization'] = `Bearer ${token}`
        }
      },

      setUser: (user) => set({ user }),

      /** Làm mới user + permissions từ Role (sau khi admin đổi Vai trò). */
      refreshUser: async () => {
        try {
          const response = await api.get('/users/me/')
          const user = response?.data
          if (user?.id) {
            set({ user })
            return user
          }
        } catch (error) {
          console.warn('[AuthStore] refreshUser failed:', error)
        }
        return null
      },
    }),
    {
      name: 'auth-storage',
      storage: createJSONStorage(() => sessionStorage),
      onRehydrateStorage: () => (state) => {
        // Called after Zustand finishes restoring state from sessionStorage.
        // Prevents ProtectedRoute from redirecting during the brief hydration window.
        state?.setHasHydrated(true)
        // Đồng bộ quyền mới nhất từ Role sau F5
        if (state?.token && state?.isAuthenticated) {
          state.refreshUser?.()
        }
      },
    }
  )
)

// Initialize token in axios if exists
try {
  const stored = sessionStorage.getItem('auth-storage')
  if (stored) {
    const parsed = JSON.parse(stored)
    if (parsed?.state?.token) {
      api.defaults.headers.common['Authorization'] = `Bearer ${parsed.state.token}`
    }
  }
} catch (e) {
  console.warn('Error reading auth storage:', e)
}

export { useAuthStore }
