import { useEffect, useState } from 'react'
import api from '../../utils/api'

/**
 * Ảnh đại diện theo id người (hồ sơ nhân viên hoặc tài khoản) — `GET /api/avatars/?ids=`.
 * Mọi ô trên trang hỏi cùng lúc được gom thành một request (chờ 30 ms); kết quả nhớ trong phiên
 * (id không có ảnh = null, không hỏi lại). Lỗi mạng → coi như chưa có ảnh tới khi tải lại trang.
 */
const MAX_IDS = 400
const cache = new Map() // id → url | null
const listeners = new Set()
let queue = new Set()
let timer = null

const notify = () => listeners.forEach((fn) => fn())

async function flush() {
  timer = null
  const ids = Array.from(queue)
  queue = new Set()
  for (let i = 0; i < ids.length; i += MAX_IDS) {
    const chunk = ids.slice(i, i + MAX_IDS)
    try {
      const res = await api.get('/avatars/', { params: { ids: chunk.join(',') } })
      const found = res?.data?.avatars || {}
      chunk.forEach((id) => cache.set(id, found[String(id)] || null))
    } catch {
      chunk.forEach((id) => cache.set(id, null)) // không hỏi lại liên tục; Làm mới trang (F5) hỏi lại
    }
  }
  notify()
}

function request(id) {
  if (cache.has(id) || queue.has(id)) return
  queue.add(id)
  if (!timer) timer = setTimeout(flush, 30)
}

const toId = (v) => {
  const n = Number(v)
  return Number.isInteger(n) && n > 0 ? n : null
}

/** URL ảnh của một người (`/api/public/avatar/...`) hoặc null khi chưa có / đang tải. */
export function useAvatarUrl(userId) {
  const id = toId(userId)
  const [, setTick] = useState(0)
  useEffect(() => {
    if (!id) return undefined
    const fn = () => {
      request(id) // bản nhớ vừa bị xóa (forgetAvatars) → hỏi lại
      setTick((t) => t + 1)
    }
    listeners.add(fn)
    request(id)
    return () => listeners.delete(fn)
  }, [id])
  return id ? cache.get(id) || null : null
}

/** Đổi ảnh của chính mình (Hồ sơ cá nhân) → bỏ toàn bộ bản nhớ (cả id hồ sơ liên kết) để các danh sách hỏi lại. */
export function forgetAvatars() {
  if (!cache.size) return
  cache.clear()
  notify()
}
