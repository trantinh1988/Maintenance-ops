import { useCallback, useEffect, useState } from 'react'
import api, { getResponseObject } from '../../../utils/api'

/**
 * KPI trang Sửa chữa (`/repairs/kpi-summary/`): đếm trạng thái theo kỳ + `attention` tồn đọng mọi thời điểm.
 */
export function useRepairKpi({ operatingYear, month = null }) {
  const [kpi, setKpi] = useState(null)
  const [loading, setLoading] = useState(false)

  const refresh = useCallback(async () => {
    setLoading(true)
    try {
      const params = {}
      if (operatingYear) params.operating_year = operatingYear
      if (month >= 1 && month <= 12) params.month = month
      const res = await api.get('/repairs/kpi-summary/', { params })
      setKpi(getResponseObject(res))
    } catch (err) {
      console.error('[useRepairKpi]', err)
      setKpi(null)
    } finally {
      setLoading(false)
    }
  }, [operatingYear, month])

  useEffect(() => {
    refresh()
  }, [refresh])

  return { kpi, loading, refresh }
}
