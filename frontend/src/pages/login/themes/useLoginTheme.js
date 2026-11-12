import { useEffect, useState } from 'react'
import dayjs from 'dayjs'
import { getApiBaseURL } from '../../../utils/api'

/**
 * Chủ đề ngày lễ đang chạy (`GET /api/public/login-theme/`, không cần đăng nhập).
 * Nhớ kết quả theo ngày ở localStorage → lần mở sau trong ngày hiện chủ đề ngay, không nháy;
 * vẫn hỏi lại máy chủ ở nền để nhận thay đổi trong Cài đặt.
 */
const STORAGE_KEY = 'mo_login_theme'

function readCached() {
  try {
    const cached = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')
    return cached?.date === dayjs().format('YYYY-MM-DD') ? cached.theme || null : null
  } catch {
    return null
  }
}

export default function useLoginTheme() {
  const [theme, setTheme] = useState(readCached)

  useEffect(() => {
    let alive = true
    fetch(`${getApiBaseURL()}/public/login-theme/`, { headers: { Accept: 'application/json' } })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!alive || !data) return
        setTheme(data.theme || null)
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify({ date: dayjs().format('YYYY-MM-DD'), theme: data.theme || null }))
        } catch {
          // trình duyệt chặn lưu trữ: bỏ qua
        }
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  return theme
}
