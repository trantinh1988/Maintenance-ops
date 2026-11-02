import { useCallback, useEffect, useRef, useState } from 'react'
import api from '../../utils/api'

/** GET /maintenance-overview/reports-coverage/?year=&month= — đợt đã xong có / thiếu biên bản. */
const useReportsCoverage = (year, month = null) => {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const seqRef = useRef(0)

  const load = useCallback(async () => {
    const seq = ++seqRef.current
    setLoading(true)
    try {
      const params = { year }
      if (month) params.month = month
      const res = await api.get('/maintenance-overview/reports-coverage/', { params, timeout: 60000 })
      if (seq === seqRef.current) setData(res.data || null)
    } catch {
      if (seq === seqRef.current) setData(null)
    } finally {
      if (seq === seqRef.current) setLoading(false)
    }
  }, [year, month])

  useEffect(() => {
    load()
  }, [load])

  return { data, loading, reload: load }
}

export default useReportsCoverage
