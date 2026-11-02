import { useCallback, useEffect, useRef, useState } from 'react'
import api from '../../../utils/api'

/**
 * Tình trạng bảo trì từng công trình — GET /maintenance-overview/buildings/
 * (services/maintenance_overview.build_buildings_health). Lỗi tải không chặn trang danh mục.
 */
const useBuildingsHealth = () => {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const seqRef = useRef(0)

  const load = useCallback(async ({ force = false } = {}) => {
    const seq = ++seqRef.current
    setLoading(true)
    try {
      const res = await api.get('/maintenance-overview/buildings/', {
        params: force ? { cache_ttl: 0 } : undefined,
        timeout: 60000,
      })
      if (seq === seqRef.current) setData(res.data || null)
    } catch {
      if (seq === seqRef.current) setData(null)
    } finally {
      if (seq === seqRef.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  return {
    healthById: data?.buildings || {},
    summary: data?.summary || null,
    dueDays: data?.due_days || 20,
    expiringDays: data?.expiring_days || 60,
    loading,
    reload: () => load({ force: true }),
  }
}

export default useBuildingsHealth
