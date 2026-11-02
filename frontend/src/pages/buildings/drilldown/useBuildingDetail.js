import { useCallback, useEffect, useRef, useState } from 'react'
import api, { getApiErrorMessage } from '../../../utils/api'

/** GET /maintenance-overview/buildings/:id/?system_type_id=&schedule_id= */
const useBuildingDetail = (buildingId, { systemTypeId = null, scheduleId = null } = {}) => {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const seqRef = useRef(0)

  const load = useCallback(
    async ({ force = false } = {}) => {
      if (!buildingId) return
      const seq = ++seqRef.current
      setLoading(true)
      setError(null)
      try {
        const params = {}
        if (systemTypeId) params.system_type_id = systemTypeId
        if (scheduleId) params.schedule_id = scheduleId
        if (force) params.cache_ttl = 0
        const res = await api.get(`/maintenance-overview/buildings/${buildingId}/`, { params, timeout: 60000 })
        if (seq === seqRef.current) setData(res.data || null)
      } catch (err) {
        if (seq === seqRef.current) {
          setData(null)
          setError(getApiErrorMessage(err, 'Không tải được dữ liệu công trình.'))
        }
      } finally {
        if (seq === seqRef.current) setLoading(false)
      }
    },
    [buildingId, systemTypeId, scheduleId]
  )

  useEffect(() => {
    load()
  }, [load])

  return { data, loading, error, reload: () => load({ force: true }) }
}

export default useBuildingDetail
