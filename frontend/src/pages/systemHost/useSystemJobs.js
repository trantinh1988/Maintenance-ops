import { useCallback, useEffect, useState } from 'react'
import api from '../../utils/api'
import { setVisibleInterval } from '../../utils/visibilityPoll'

/** Tác vụ nền + cảnh báo đang mở, tự cập nhật mỗi 30 giây khi tab đang hiện. */
const useSystemJobs = () => {
  const [loading, setLoading] = useState(true)
  const [jobs, setJobs] = useState([])
  const [alerts, setAlerts] = useState([])
  const [error, setError] = useState('')

  const reload = useCallback(async () => {
    try {
      const response = await api.get('/system/jobs/')
      setJobs(response.data?.jobs || [])
      setAlerts(response.data?.alerts || [])
      setError('')
    } catch {
      setError('Không tải được tác vụ nền.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    reload()
  }, [reload])

  useEffect(() => setVisibleInterval(reload, 30000), [reload])

  return { jobs, alerts, loading, error, reload }
}

export default useSystemJobs
