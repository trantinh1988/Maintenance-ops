import { useCallback, useEffect, useState } from 'react'
import api, { getResponseObject } from '../../utils/api'

const DISMISS_KEY = 'mo_lead_suggest_dismissed'

const readDismissed = () => {
  try {
    return JSON.parse(sessionStorage.getItem(DISMISS_KEY) || '[]')
  } catch {
    return []
  }
}

/**
 * Gợi ý người phụ trách cho phiếu chưa giao — GET /lead-suggestions/?kind=incident|repair (services/lead_suggest).
 * refreshKey đổi (vd. sau khi lưu phiếu) → tải lại. «Để sau» ẩn phiếu đó trong phiên trình duyệt này
 * (gửi `id` kế tiếp không cần: backend luôn trả phiếu ưu tiên nhất, phiếu đã ẩn thì thanh không hiện).
 */
export default function useLeadSuggestion(kind, { enabled = true, refreshKey = 0 } = {}) {
  const [data, setData] = useState(null)
  const [dismissed, setDismissed] = useState(readDismissed)

  useEffect(() => {
    if (!enabled) {
      setData(null)
      return undefined
    }
    let cancelled = false
    api.get('/lead-suggestions/', { params: { kind } })
      .then((res) => { if (!cancelled) setData(getResponseObject(res)) })
      .catch(() => { if (!cancelled) setData(null) })
    return () => { cancelled = true }
  }, [kind, enabled, refreshKey])

  const dismiss = useCallback((ticketId) => {
    setDismissed((prev) => {
      const next = [...new Set([...prev, `${kind}:${ticketId}`])].slice(-50)
      try {
        sessionStorage.setItem(DISMISS_KEY, JSON.stringify(next))
      } catch {
        // trình duyệt chặn bộ nhớ: chỉ ẩn trong lần mở trang này
      }
      return next
    })
  }, [kind])

  const ticket = data?.ticket
  const hidden = !ticket || !(data?.candidates || []).length || dismissed.includes(`${kind}:${ticket.id}`)
  return { suggestion: hidden ? null : data, dismiss }
}
