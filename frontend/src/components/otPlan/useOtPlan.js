import { useCallback, useEffect, useMemo, useState } from 'react'
import { message } from 'antd'
import { applyOtTemplate, fetchOtPlan, saveOtPlan } from './otPlanApi'
import { cellKey } from './otPlanModel'

const errorText = (err, fallback) => err?.response?.data?.detail || fallback

/**
 * Ô Tăng ca của một phiếu (dự án: một Công việc) trong khoảng ngày của lưới.
 * source = { sourceType, sourceId, projectTaskId? } — không có sourceId (phiếu chưa lưu) thì tắt.
 * Lưu ngay khi bấm Lưu trong popup (không chờ nút Lưu của lưới): máy chủ tạo / sửa / hủy phiếu OT nguồn A.
 */
export default function useOtPlan(source, from, to) {
  const sourceType = source?.sourceType
  const sourceId = source?.sourceId
  const projectTaskId = source?.projectTaskId || null
  const [state, setState] = useState({ enabled: false, canEdit: false, quickHours: [], cells: [] })
  const [saving, setSaving] = useState(false)

  const params = useMemo(() => (sourceType && sourceId ? {
    source_type: sourceType,
    source_id: sourceId,
    ...(projectTaskId ? { project_task_id: projectTaskId } : {}),
  } : null), [sourceType, sourceId, projectTaskId])

  const reload = useCallback(async () => {
    if (!params || (sourceType === 'project' && !projectTaskId)) {
      setState({ enabled: false, canEdit: false, quickHours: [], cells: [] })
      return
    }
    try {
      const data = await fetchOtPlan({ ...params, ...(from ? { from } : {}), ...(to ? { to } : {}) })
      setState({
        enabled: Boolean(data?.enabled),
        canEdit: Boolean(data?.can_edit),
        quickHours: data?.quick_hours || [],
        today: data?.today,
        cells: data?.cells || [],
      })
    } catch {
      setState({ enabled: false, canEdit: false, quickHours: [], cells: [] })
    }
  }, [params, from, to, sourceType, projectTaskId])

  useEffect(() => { reload() }, [reload])

  const cellMap = useMemo(
    () => new Map(state.cells.map((cell) => [cellKey(cell.user_id, cell.work_date), cell])),
    [state.cells],
  )

  const save = async (changes) => {
    setSaving(true)
    try {
      await saveOtPlan({ ...params, changes })
      await reload()
      return true
    } catch (err) {
      message.error(errorText(err, 'Không lưu được Tăng ca'))
      return false
    } finally {
      setSaving(false)
    }
  }

  const applyTemplate = async (body) => {
    setSaving(true)
    try {
      const data = await applyOtTemplate({ ...params, ...body })
      await reload()
      message.success(data?.applied ? `Đã áp Tăng ca cho ${data.applied} ô` : 'Không có ô nào khớp mẫu')
      return true
    } catch (err) {
      message.error(errorText(err, 'Không áp được mẫu OT'))
      return false
    } finally {
      setSaving(false)
    }
  }

  return { ...state, cellMap, save, applyTemplate, saving, reload }
}
