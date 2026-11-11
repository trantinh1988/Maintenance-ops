/**
 * Nơi lưu phiên đăng nhập.
 * - Có tích «Duy trì đăng nhập» → localStorage: đóng trình duyệt / app vẫn còn (30 ngày, admin 7 ngày —
 *   backend services/auth_sessions.py quyết định thời hạn).
 * - Không tích → sessionStorage như cũ: đóng tab là hết phiên.
 * Đang phải đổi mật khẩu thì chỉ giữ trong tab cho tới khi đổi xong.
 */
export const AUTH_KEY = 'auth-storage'

const safe = (fn, fallback = null) => {
  try {
    return fn()
  } catch {
    return fallback
  }
}

export function readAuthRaw() {
  return safe(() => localStorage.getItem(AUTH_KEY)) || safe(() => sessionStorage.getItem(AUTH_KEY)) || null
}

/** state đã lưu ({token, refresh_token, remember, user, …}) hoặc null. */
export function readAuthState() {
  const raw = readAuthRaw()
  if (!raw) return null
  return safe(() => JSON.parse(raw)?.state || null)
}

export function clearAuthStorage() {
  safe(() => localStorage.removeItem(AUTH_KEY))
  safe(() => sessionStorage.removeItem(AUTH_KEY))
}

function keepsAcrossRestart(value) {
  const state = safe(() => JSON.parse(value)?.state)
  return Boolean(state?.isAuthenticated && state?.remember && !state?.mustChangePassword)
}

/** StateStorage cho zustand persist (createJSONStorage). */
export const authPersistStorage = {
  getItem: (name) => safe(() => localStorage.getItem(name)) || safe(() => sessionStorage.getItem(name)) || null,
  setItem: (name, value) => {
    if (keepsAcrossRestart(value)) {
      safe(() => localStorage.setItem(name, value))
      safe(() => sessionStorage.removeItem(name))
    } else {
      safe(() => sessionStorage.setItem(name, value))
      safe(() => localStorage.removeItem(name))
    }
  },
  removeItem: (name) => {
    safe(() => localStorage.removeItem(name))
    safe(() => sessionStorage.removeItem(name))
  },
}
