import { Card, Empty, Tag, Timeline } from 'antd'
import { SwapOutlined } from '@ant-design/icons'
import { formatDateTime } from '../utils'

export default function IncidentTransferHistory({ transfers = [] }) {
  if (!transfers.length) {
    return (
      <Card size="small" title="Lịch sử chuyển giao" className="incident-detail-section">
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có lần chuyển giao nào" />
      </Card>
    )
  }

  return (
    <Card size="small" title="Lịch sử chuyển giao" className="incident-detail-section">
      <Timeline>
        {transfers.map((item) => (
          <Timeline.Item key={item.id} color="orange" dot={<SwapOutlined />}>
            <div>
              <strong>{item.from_user_name || '—'}</strong>
              <span className="incident-transfer-arrow"> → </span>
              <strong>{item.to_user_name || '—'}</strong>
              <Tag color="orange" style={{ marginLeft: 8 }}>Đã chuyển</Tag>
              <div className="incident-timeline-meta">
                {formatDateTime(item.transferred_at)}
                {item.reason ? ` · ${item.reason}` : ''}
              </div>
              {item.work_progress ? (
                <div className="incident-timeline-meta">Tiến độ: {item.work_progress}</div>
              ) : null}
            </div>
          </Timeline.Item>
        ))}
      </Timeline>
    </Card>
  )
}
