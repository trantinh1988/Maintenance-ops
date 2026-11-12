/**
 * Chế độ giao diện Sáng / Tối / Hệ thống — mỗi người tự chọn, lưu ở trình duyệt (localStorage).
 *
 * - `mode` = lựa chọn: 'light' | 'dark' | 'system'; `resolved` = 'light' | 'dark' đang áp dụng.
 * - Áp lên <html data-theme="…"> + `color-scheme`; biến `--app-*` của index.css đổi theo.
 * - 'system' theo `prefers-color-scheme` và tự đổi khi hệ điều hành đổi.
 * - index.html có script nhỏ đặt data-theme trước khi React chạy (không nháy trắng) — giữ cùng khóa STORAGE_KEY.
 */
import { useSyncExternalStore } from 'react'

export const STORAGE_KEY = 'mo_theme_mode'
export const THEME_MODES = ['light', 'dark', 'system']

const media = typeof window !== 'undefined' && window.matchMedia
  ? window.matchMedia('(prefers-color-scheme: dark)')
  : null

function readMode() {
  try {
    const value = localStorage.getItem(STORAGE_KEY)
    return THEME_MODES.includes(value) ? value : 'light'
  } catch {
    return 'light'
  }
}

const resolve = (mode) => (mode === 'system' ? (media?.matches ? 'dark' : 'light') : mode)

let state = { mode: readMode(), resolved: 'light' }
state = { ...state, resolved: resolve(state.mode) }
const listeners = new Set()

function apply() {
  const root = document.documentElement
  root.dataset.theme = state.resolved
  root.style.colorScheme = state.resolved
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', state.resolved === 'dark' ? '#0b1220' : '#1677ff')
}

function emit(next) {
  if (next.mode === state.mode && next.resolved === state.resolved) return
  state = next
  apply()
  listeners.forEach((listener) => listener())
}

export function setThemeMode(mode) {
  if (!THEME_MODES.includes(mode)) return
  try {
    localStorage.setItem(STORAGE_KEY, mode)
  } catch {
    // trình duyệt chặn lưu trữ: chỉ đổi trong phiên này
  }
  emit({ mode, resolved: resolve(mode) })
}

export function initThemeMode() {
  apply()
  media?.addEventListener?.('change', () => {
    if (state.mode === 'system') emit({ ...state, resolved: resolve('system') })
  })
  // Đổi ở tab khác → tab này theo
  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY) {
      const mode = readMode()
      emit({ mode, resolved: resolve(mode) })
    }
  })
}

const subscribe = (listener) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
const getSnapshot = () => state

/** { mode, resolved } */
export function useThemeMode() {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}
