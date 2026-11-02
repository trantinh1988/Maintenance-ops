import { useEffect, useRef, useState } from 'react'
import api from '../../utils/api'

const DEBOUNCE_MS = 250
const MIN_QUERY = 2
const EMPTY = { tickets: [], buildings: [], people: [] }

/** Mã phiếu thường có chữ số và gạch ("B_CC-26-003", "SC26-T10-115", "DA-001") → nhóm Mã phiếu lên đầu */
export const looksLikeCode = (q) => /\d/.test(q) && /[-_]/.test(q) && !/\s/.test(q.trim())

/**
 * Kết quả tìm trên máy chủ cho ô Ctrl+K (`GET /api/quick-search/?q=`): mã phiếu, công trình (kèm số việc đang mở),
 * nhân viên. Gõ liên tục → chờ DEBOUNCE_MS, request cũ bị hủy. Lỗi → không có kết quả (phần tìm trang vẫn chạy).
 */
export default function useQuickSearch(query, enabled) {
  const [result, setResult] = useState(EMPTY)
  const [loading, setLoading] = useState(false)
  const abortRef = useRef(null)

  useEffect(() => {
    const q = String(query || '').trim()
    abortRef.current?.abort()
    if (!enabled || q.length < MIN_QUERY) {
      setResult(EMPTY)
      setLoading(false)
      return undefined
    }
    setLoading(true)
    const timer = window.setTimeout(async () => {
      const controller = new AbortController()
      abortRef.current = controller
      try {
        const { data } = await api.get('/quick-search/', { params: { q }, signal: controller.signal, timeout: 15000 })
        if (!controller.signal.aborted) setResult({ ...EMPTY, ...(data || {}) })
      } catch (_) {
        if (!controller.signal.aborted) setResult(EMPTY)
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }, DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [query, enabled])

  return { result, loading }
}
