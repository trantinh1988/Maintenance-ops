import { useCallback, useEffect, useRef, useState } from 'react'
import { checkMaintenanceDuplicate } from '../assignmentListApi'

/**
 * Debounced server-side duplicate warning for maintenance form.
 */
export function useMaintenanceDuplicateWarning({
  enabled,
  buildingId,
  systemTypeId,
  soThuTuDot,
  excludeTaskId,
}) {
  const [duplicateWarning, setDuplicateWarning] = useState(null)
  const [checking, setChecking] = useState(false)
  const fetchIdRef = useRef(0)

  const checkNow = useCallback(async () => {
    if (!enabled || !buildingId || systemTypeId == null || soThuTuDot == null) {
      setDuplicateWarning(null)
      return { exists: false }
    }
    const fetchId = ++fetchIdRef.current
    setChecking(true)
    try {
      const result = await checkMaintenanceDuplicate({
        building: buildingId,
        systemType: systemTypeId,
        soThuTuDot,
        excludeId: excludeTaskId,
      })
      if (fetchId !== fetchIdRef.current) return result
      setDuplicateWarning(
        result?.exists
          ? 'Đã tồn tại công việc cùng Khu vực → Công trình → Hệ thống → Đợt'
          : null,
      )
      return result
    } catch (_) {
      if (fetchId === fetchIdRef.current) setDuplicateWarning(null)
      return { exists: false }
    } finally {
      if (fetchId === fetchIdRef.current) setChecking(false)
    }
  }, [enabled, buildingId, systemTypeId, soThuTuDot, excludeTaskId])

  useEffect(() => {
    if (!enabled || !buildingId || systemTypeId == null || soThuTuDot == null) {
      setDuplicateWarning(null)
      return undefined
    }
    const timer = setTimeout(() => {
      checkNow()
    }, 300)
    return () => clearTimeout(timer)
  }, [enabled, buildingId, systemTypeId, soThuTuDot, excludeTaskId, checkNow])

  return { duplicateWarning, checking, checkNow }
}
