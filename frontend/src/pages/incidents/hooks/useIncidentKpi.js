import { useCallback, useEffect, useState } from 'react'
import api, { getResponseObject } from '../../../utils/api'

/**
 * Loads incident KPI summary for the status strip (same endpoint as Overview).
 * Scoped by operating year (+ optional month) to stay aligned with list filters.
 */
export function useIncidentKpi({ operatingYear, month = null, enabled = true }) {
  const [kpi, setKpi] = useState(null)
  const [loading, setLoading] = useState(false)

  const refresh = useCallback(async () => {
    if (!enabled) {
      setKpi(null)
      return
    }
    setLoading(true)
    try {
      const params = {}
      if (operatingYear) params.operating_year = operatingYear
      if (month >= 1 && month <= 12) params.month = month
      const res = await api.get('/incidents/kpi-summary/', { params })
      setKpi(getResponseObject(res))
    } catch (err) {
      console.error('[useIncidentKpi]', err)
      setKpi(null)
    } finally {
      setLoading(false)
    }
  }, [enabled, operatingYear, month])

  useEffect(() => {
    refresh()
  }, [refresh])

  return { kpi, loading, refresh }
}
