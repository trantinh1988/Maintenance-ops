import { useCallback, useEffect, useState } from 'react'
import api from '../utils/api'
import {
  getDefaultWorkScheduleConfig,
  parseWorkScheduleSettingsFromApi,
  setWorkScheduleConfig,
  formatHourForApi,
} from '../utils/sundayOvertimeUtils'

export function useWorkScheduleSettings() {
  const [config, setConfig] = useState(getDefaultWorkScheduleConfig())
  const [loading, setLoading] = useState(true)

  const applyConfig = useCallback((parsed) => {
    setConfig(parsed)
    setWorkScheduleConfig(parsed)
  }, [])

  const fetchSettings = useCallback(async () => {
    try {
      const res = await api.get('/work-schedule/settings/')
      const parsed = parseWorkScheduleSettingsFromApi(res?.data)
      applyConfig(parsed)
      return parsed
    } catch (error) {
      console.error('Failed to load work schedule settings:', error)
      return getDefaultWorkScheduleConfig()
    } finally {
      setLoading(false)
    }
  }, [applyConfig])

  useEffect(() => {
    fetchSettings()
  }, [fetchSettings])

  const saveSettings = useCallback(async ({
    businessHourStart,
    businessHourEnd,
    afterHoursGraceMinutes,
    saturdayOff,
    sundayOff,
  }) => {
    const payload = {
      business_hour_start: formatHourForApi(businessHourStart),
      business_hour_end: formatHourForApi(businessHourEnd),
      after_hours_grace_minutes: afterHoursGraceMinutes,
      saturday_off: saturdayOff === true,
      sunday_off: sundayOff !== false,
    }
    const res = await api.put('/work-schedule/settings/', payload)
    const parsed = parseWorkScheduleSettingsFromApi(res?.data)
    applyConfig(parsed)
    return parsed
  }, [applyConfig])

  return { config, loading, fetchSettings, saveSettings }
}
