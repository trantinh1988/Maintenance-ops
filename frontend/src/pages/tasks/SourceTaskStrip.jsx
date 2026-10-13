import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Tag } from 'antd'
import { fetchSourceSummary } from './api'
import { STATUS_META } from './constants'
import './tasks.css'

export default function SourceTaskStrip({ sourceType, sourceId }) {
  const [data, setData] = useState(null)

  useEffect(() => {
    if (!sourceType || !sourceId) return undefined
    let alive = true
    fetchSourceSummary(sourceType, sourceId)
      .then((next) => {
        if (alive) setData(next)
      })
      .catch(() => {
        if (alive) setData(null)
      })
    return () => {
      alive = false
    }
  }, [sourceType, sourceId])

  if (!data || (data.open_count === 0 && data.done_count === 0)) return null

  return (
    <div className="source-task-strip">
      <strong>Bảng công việc</strong>
      <span>{data.open_count} đang giữ · {data.photo_count} ảnh</span>
      {data.assignees.slice(0, 4).map((person) => (
        <Tag key={person.task_id} color={STATUS_META[person.status]?.color}>
          {person.name}
        </Tag>
      ))}
      {data.all_parts_done ? (
        <span className="source-task-strip__hint">Mọi phần việc đã xong. Hãy cập nhật trạng thái phiếu.</span>
      ) : null}
      <Link to={`/tasks?source_type=${sourceType}&source_id=${sourceId}`}>Mở Bảng công việc</Link>
    </div>
  )
}
