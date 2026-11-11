import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import api, { cancelAllPendingRequests, setAuthBridge } from '../utils/api'
import { clearToolDrafts } from '../utils/toolDraft'
import { AUTH_KEY, authPersistStorage, clearAuthStorage, readAuthState } from '../utils/authStorage'

const useAuthStore = create(
  persist(
    (set, get) => ({
      token: null,
      refresh_token: null,
      // «Duy trì đăng nhập»: lưu localStorage, không tự đăng xuất khi không thao tác.
      remember: false,
      // Đăng nhập bằng mật khẩu tạm / mật khẩu admin cấp → phải đổi trước khi vào app.
      mustChangePassword: false,
      user: null,
      isAuthenticated: false,
      _hasHydrated: false,
      setHasHydrated: (value) => set({ _hasHydrated: value }),

      /** Nhận cặp token mới (làm mới token, đổi mật khẩu). */
      applySession: (data = {}) => {
        if (!data.access) return
        api.defaults.headers.common['Authorization'] = `Bearer ${data.access}`
        const next = { token: data.access, isAuthenticated: true }
        if (data.refresh) next.refresh_token = data.refresh
        if (typeof data.remember === 'boolean') next.remember = data.remember
        if (typeof data.must_change_password === 'boolean') next.mustChangePassword = data.must_change_password
        if (data.user?.id) next.user = data.user
        set(next)
      },

      setMustChangePassword: (value) => set({ mustChangePassword: Boolean(value) }),

      login: async (username, password, remember = false) => {
        try {
          console.log('[AuthStore] Attempting login for username:', username)
          cancelAllPendingRequests()
          // Login ưu tiên: không xếp hàng, timeout 25s (nginx auth block ~30s)
          const response = await api.post('/auth/login/', {
            username,
            password,
            remember: Boolean(remember),
          }, {
            timeout: 85000,
            skipConcurrencyQueue: true,
          })
          
          console.log('[AuthStore] Login response:', response.status, response.data)
          
          // Custom endpoint returns { access: "...", refresh: "...", user: {...} }
          const { access, refresh, user, must_change_password: mustChange } = response.data
          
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
            remember: Boolean(remember),
            mustChangePassword: Boolean(mustChange),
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
        const { user, refresh_token: refresh } = get()
        // Ghi giờ đăng xuất (cần access token) rồi thu hồi refresh token của thiết bị này.
        try {
          if (user?.id) {
            await api.patch('/login-history/record-logout/', {
              user_id: user.id
            }).catch(err => {
              // Don't fail logout if history recording fails
              console.warn('Failed to record logout:', err)
            })
          }
        } catch (error) {
          console.warn('Error recording logout:', error)
        }
        if (refresh) {
          api.post('/auth/logout/', { refresh }, { skipConcurrencyQueue: true, timeout: 10000 }).catch(() => {})
        }

        set({
          token: null,
          refresh_token: null,
          remember: false,
          mustChangePassword: false,
          user: null,
          isAuthenticated: false,
        })
        delete api.defaults.headers.common['Authorization']
        clearToolDrafts()
        clearAuthStorage()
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
            const next = { user }
            if (typeof user.must_change_password === 'boolean') next.mustChangePassword = user.must_change_password
            set(next)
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
      // localStorage khi «Duy trì đăng nhập», sessionStorage khi không (utils/authStorage.js).
      storage: createJSONStorage(() => authPersistStorage),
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
  const token = readAuthState()?.token
  if (token) {
    api.defaults.headers.common['Authorization'] = `Bearer ${token}`
  }
} catch (e) {
  console.warn('Error reading auth storage:', e)
}

setAuthBridge({
  onRefreshed: (data) => useAuthStore.getState().applySession(data),
  onPasswordChangeRequired: () => useAuthStore.getState().setMustChangePassword(true),
})

// «Duy trì đăng nhập» dùng chung localStorage giữa các tab: tab khác làm mới token / đăng xuất
// thì tab này theo cùng.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key !== AUTH_KEY || event.storageArea !== window.localStorage) return
    const state = useAuthStore.getState()
    if (!state.remember) return
    if (event.newValue === null) {
      if (state.isAuthenticated && window.location.pathname !== '/login') {
        delete api.defaults.headers.common['Authorization']
        window.location.href = '/login'
      }
      return
    }
    useAuthStore.persist.rehydrate()
  })
}

export { useAuthStore }
