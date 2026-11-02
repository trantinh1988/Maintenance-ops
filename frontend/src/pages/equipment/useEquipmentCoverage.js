import { useCallback, useEffect, useRef, useState } from 'react'
import api from '../../utils/api'

/** GET /maintenance-overview/equipment-coverage/ — số liệu thẻ thống kê + ma trận độ phủ. */
const useEquipmentCoverage = () => {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const seqRef = useRef(0)

  const load = useCallback(async () => {
    const seq = ++seqRef.current
    setLoading(true)
    try {
      const res = await api.get('/maintenance-overview/equipment-coverage/', { timeout: 60000 })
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

  return { data, loading, reload: load }
}

export default useEquipmentCoverage
