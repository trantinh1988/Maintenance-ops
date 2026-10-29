import { useEffect, useMemo, useState } from 'react'
import dayjs from 'dayjs'
import api, { getResponseObject } from '../../utils/api'

/** Ca chồng nhau: Cả ngày chồng mọi ca; Sáng và Chiều không chồng nhau */
export const shiftsOverlap = (a, b) => {
  const x = a || 'full'
  const y = b || 'full'
  return x === 'full' || y === 'full' || x === y
}

/**
 * Việc khác của các nhân viên trong khoảng ngày (GET /staffing-busy/), dùng khi đang soạn lưới
 * phân công chưa lưu. Trả object "userId|YYYY-MM-DD" → [{ kind_label, title, shift, link }].
 * exclude: { kind: 'construction' | 'project', id } — bỏ chính phiếu đang sửa.
 * Lỗi mạng chỉ làm mất cảnh báo, không chặn form.
 */
export function useStaffingBusy({ userIds = [], startDate, endDate, exclude = null, enabled = true }) {
  const [busy, setBusy] = useState({})
  const key = useMemo(
    () => [...new Set(userIds.map(Number).filter(Number.isFinite))].sort((a, b) => a - b).join(','),
    [userIds],
  )
  const from = startDate ? dayjs(startDate).format('YYYY-MM-DD') : null
  const to = endDate || startDate ? dayjs(endDate || startDate).format('YYYY-MM-DD') : null
  const excludeKind = exclude?.kind
  const excludeId = exclude?.id

  useEffect(() => {
    if (!enabled || !key || !from || !to) {
      setBusy({})
      return undefined
    }
    let cancelled = false
    const timer = setTimeout(async () => {
      try {
        const params = { user_ids: key, from, to }
        if (excludeKind && excludeId) {
          params.exclude_kind = excludeKind
          params.exclude_id = excludeId
        }
        const res = await api.get('/staffing-busy/', { params })
        if (!cancelled) setBusy(getResponseObject(res)?.busy || {})
      } catch {
        if (!cancelled) setBusy({})
      }
    }, 400)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [enabled, key, from, to, excludeKind, excludeId])

  return busy
}
