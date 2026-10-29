import { useCallback, useEffect, useRef, useState } from 'react'
import { message } from 'antd'

/**
 * Nạp dữ liệu hàng đợi khi `enabled` (đang ở chế độ Hàng đợi). `reload()` gọi lại sau thao tác.
 * fetcher: () => Promise<record[]>
 */
export function useWorkQueue(fetcher, enabled) {
  const [records, setRecords] = useState([])
  const [loading, setLoading] = useState(false)
  const gen = useRef(0)

  const reload = useCallback(async () => {
    if (!enabled) return
    const id = ++gen.current
    setLoading(true)
    try {
      const rows = await fetcher()
      if (id === gen.current) setRecords(rows)
    } catch (err) {
      if (id === gen.current) message.error('Không tải được hàng đợi công việc')
    } finally {
      if (id === gen.current) setLoading(false)
    }
  }, [fetcher, enabled])

  useEffect(() => {
    reload()
  }, [reload])

  return { records, loading, reload }
}
