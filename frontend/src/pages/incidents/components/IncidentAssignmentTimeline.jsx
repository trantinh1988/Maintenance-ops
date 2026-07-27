import { Card, Timeline } from 'antd'
import { formatDateTime } from '../utils'

/** Lịch sử phân công NV — không gắn tag trạng thái sau tên. */
export default function IncidentAssignmentTimeline({ assignments = [], excludeUserId = null }) {
  const rows = (assignments || []).filter((a) => {
    if (excludeUserId == null) return true
    const uid = a?.user ?? a?.user_id
    if (uid == null) return true
    return Number(uid) !== Number(excludeUserId)
  })

  if (!rows.length) return null

  return (
    <Card size="small" title="Lịch sử phân công" className="incident-detail-section">
      <Timeline>
        {rows.map((assignment) => (
          <Timeline.Item key={assignment.id} color="blue">
            <div>
              <strong>{assignment.user_name || 'N/A'}</strong>
              <div className="incident-timeline-meta">
                Phân công: {formatDateTime(assignment.assigned_at)}
                {assignment.started_at && ` | Bắt đầu: ${formatDateTime(assignment.started_at)}`}
                {assignment.completed_at && ` | Hoàn thành: ${formatDateTime(assignment.completed_at)}`}
              </div>
            </div>
          </Timeline.Item>
        ))}
      </Timeline>
    </Card>
  )
}
