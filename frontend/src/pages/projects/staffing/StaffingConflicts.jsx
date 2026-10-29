import { useCallback, useEffect, useMemo, useState } from 'react'
import { Alert, Button, Drawer, Empty, Tag } from 'antd'
import { useNavigate } from 'react-router-dom'
import dayjs from 'dayjs'
import api, { getResponseObject } from '../../../utils/api'

const SHIFT_LABEL = { full: 'Cả ngày', am: 'Sáng', pm: 'Chiều' }

/**
 * Tải danh sách trùng lịch của dự án (GET /projects/:id/staffing-conflicts/) — từ hôm nay trở đi.
 * `reloadKey` đổi (sau khi lưu lưới) thì tải lại.
 * Trả: data, conflictMapForTask(taskId) → Map("userId|YYYY-MM-DD" → việc khác).
 */
export function useStaffingConflicts(projectId, reloadKey) {
  const [data, setData] = useState(null)

  const load = useCallback(async () => {
    if (!projectId) return
    try {
      const res = await api.get(`/projects/${projectId}/staffing-conflicts/`)
      setData(getResponseObject(res))
    } catch {
      setData(null) // cảnh báo là phụ — lỗi không chặn lưới phân công
    }
  }, [projectId])

  useEffect(() => {
    load()
  }, [load, reloadKey])

  const byTask = useMemo(() => {
    const map = new Map()
    ;(data?.conflicts || []).forEach((c) => {
      if (!map.has(c.task_id)) map.set(c.task_id, new Map())
      map.get(c.task_id).set(`${c.user_id}|${c.date}`, c.others)
    })
    return map
  }, [data])

  const conflictMapForTask = useCallback((taskId) => byTask.get(Number(taskId)) || null, [byTask])
  return { data, conflictMapForTask, reload: load }
}

/** Nội dung tooltip của một ô bị trùng */
export const ConflictTooltip = ({ others = [] }) => (
  <div className="stc-tip">
    <strong>Trùng lịch cùng ngày:</strong>
    {others.map((o, i) => (
      <div key={`${o.kind}-${o.id}-${i}`}>
        {o.kind_label}: {o.title} ({SHIFT_LABEL[o.shift] || o.shift})
      </div>
    ))}
  </div>
)

/** Thanh cảnh báo + drawer liệt kê các ngày bị trùng lịch */
const StaffingConflictsBar = ({ data, onSelectTask }) => {
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const conflicts = data?.conflicts || []
  if (!conflicts.length) return null

  return (
    <>
      <Alert
        type="warning"
        showIcon
        className="stc-alert"
        message={`Trùng lịch: ${data.users} người · ${data.days} ngày đã có việc khác cùng ca`}
        description="Ô có viền cam trên lưới là ngày người đó đang được giao việc khác (sự cố, bảo trì, sửa chữa, hạng mục nhỏ hoặc dự án khác)."
        action={
          <Button size="small" onClick={() => setOpen(true)}>
            Xem chi tiết
          </Button>
        }
      />
      <Drawer
        title="Trùng lịch nhân sự"
        open={open}
        onClose={() => setOpen(false)}
        width="min(640px, 96vw)"
      >
        {conflicts.length === 0 ? (
          <Empty />
        ) : (
          <ul className="stc-list">
            {conflicts.map((c) => (
              <li key={`${c.task_id}-${c.user_id}-${c.date}`} className="stc-item">
                <div className="stc-head">
                  <strong>{dayjs(c.date).format('ddd DD/MM/YYYY')}</strong>
                  <span>{c.user_name}</span>
                  <Tag>{SHIFT_LABEL[c.shift] || c.shift}</Tag>
                </div>
                <button
                  type="button"
                  className="stc-task"
                  onClick={() => {
                    setOpen(false)
                    onSelectTask?.(c.task_id)
                  }}
                >
                  Dự án này: {c.task_name}
                </button>
                {c.others.map((o, i) => (
                  <button
                    key={`${o.kind}-${o.id}-${i}`}
                    type="button"
                    className="stc-other"
                    onClick={() => navigate(o.link)}
                  >
                    <Tag color="warning">{o.kind_label}</Tag>
                    {o.title} · {SHIFT_LABEL[o.shift] || o.shift}
                  </button>
                ))}
              </li>
            ))}
          </ul>
        )}
      </Drawer>
    </>
  )
}

export default StaffingConflictsBar
