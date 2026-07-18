import { Card, Tag, Timeline } from 'antd'
import { assignmentTimelineColor, formatDateTime, labelAssignmentStatus } from '../utils'

export default function IncidentAssignmentTimeline({ assignments = [] }) {
  if (!assignments.length) return null

  return (
    <Card size="small" title="Lịch sử phân công" className="incident-detail-section">
      <Timeline>
        {assignments.map((assignment) => (
          <Timeline.Item
            key={assignment.id}
            color={assignmentTimelineColor(assignment.status)}
          >
            <div>
              <strong>{assignment.user_name || 'N/A'}</strong>
              <Tag
                color={assignment.status === 'completed' ? 'green' : 'blue'}
                style={{ marginLeft: 8 }}
              >
                {labelAssignmentStatus(assignment.status)}
              </Tag>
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
