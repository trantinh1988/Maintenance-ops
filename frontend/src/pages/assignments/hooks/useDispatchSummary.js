import { useCallback, useEffect, useRef, useState } from 'react'
import api, { getResponseObject } from '../../../utils/api'

/**
 * Số liệu trang Điều phối bảo trì (`/maintenance-overview/dispatch/`): đợt cần điều phối
 * (Quá hạn / Tới hạn chưa có việc — cùng luật Kế hoạch) + tình trạng việc đã điều phối.
 * `refresh({ force: true })` bỏ cache server — gọi sau khi thêm / sửa / xóa / hoàn thành việc.
 */
export function useDispatchSummary({ enabled = true } = {}) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const gen = useRef(0)

  const refresh = useCallback(async ({ force = false } = {}) => {
    if (!enabled) return
    const id = ++gen.current
    setLoading(true)
    try {
      const res = await api.get('/maintenance-overview/dispatch/', {
        params: force ? { cache_ttl: 0 } : undefined,
        timeout: 60000,
        skipConcurrencyQueue: true,
      })
      if (id === gen.current) setData(getResponseObject(res))
    } catch (err) {
      if (id === gen.current) setData(null)
    } finally {
      if (id === gen.current) setLoading(false)
    }
  }, [enabled])

  useEffect(() => {
    refresh()
  }, [refresh])

  return { data, loading, refresh }
}
