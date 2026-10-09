import { Card, List, Badge, Button, Space, Spin, Empty, Tag } from 'antd'
import { AlertOutlined, RightOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { useNavigate } from 'react-router-dom'
import {
  INCIDENT_STATUS_COLORS,
  INCIDENT_PRIORITY_COLORS,
  getIncidentStatusLabel,
  getIncidentPriorityLabel,
  getScheduleTaskStatusDisplay,
} from '../utils/statusLabels'

const IncidentsListCard = ({ items = [], loading, onItemClick }) => {
  const navigate = useNavigate()

  return (
    <Card
      className="dashboard-list-card fade-in"
      title={
        <Space>
          <AlertOutlined style={{ color: '#ff4d4f' }} />
          <span>Danh sách sự cố</span>
          <Badge count={items.length} style={{ backgroundColor: '#ff4d4f' }} />
        </Space>
      }
      extra={
        <Button type="link" onClick={() => navigate('/incidents')}>
          Xem tất cả <RightOutlined />
        </Button>
      }
    >
      {loading ? (
        <div style={{ textAlign: 'center', padding: '24px 0' }}>
          <Spin tip="Đang tải sự cố..." />
        </div>
      ) : items.length > 0 ? (
        <List
          dataSource={items}
          renderItem={(item) => {
            const createdAt = item?.created_at || item?.reported_at || null
            const { borderColor } = getScheduleTaskStatusDisplay('incident', item.status)
            const blink = item.status === 'open'
              ? 'open'
              : item.status === 'pending' || item.status === 'transferred'
                ? 'pending'
                : null
            return (
              <List.Item
                className={`dashboard-list-item${blink ? ` dashboard-incident-blink--${blink}` : ''}`}
                style={{
                  borderLeft: blink ? undefined : `4px solid ${borderColor}`,
                  background: `linear-gradient(90deg, ${borderColor}08 0%, #fff 100%)`,
                }}
                onClick={() => onItemClick?.(item.id)}
              >
                <List.Item.Meta
                  title={
                    <div style={{ fontWeight: 600, marginBottom: 4 }}>
                      {item.title || 'Sự cố'}
                    </div>
                  }
                  description={
                    <div>
                      <div style={{ fontSize: 13, color: '#666', marginBottom: 4 }}>
                        {item.building_name || '-'}
                        {item.system_type_name ? ` • ${item.system_type_name}` : ''}
                      </div>
                      <div
                        style={{
                          fontSize: 12,
                          color: '#555',
                          marginBottom: 4,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                        title={item.error_description || item.description || undefined}
                      >
                        Mô tả: {item.error_description || item.description || '-'}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        {item.status && (
                          <Tag color={INCIDENT_STATUS_COLORS[item.status] || 'default'} style={{ margin: 0 }}>
                            {getIncidentStatusLabel(item.status)}
                          </Tag>
                        )}
                        {item.priority && (
                          <Tag color={INCIDENT_PRIORITY_COLORS[item.priority] || 'default'} style={{ margin: 0 }}>
                            {getIncidentPriorityLabel(item.priority)}
                          </Tag>
                        )}
                        <span style={{ fontSize: 12, color: '#999' }}>
                          {createdAt ? dayjs(createdAt).format('DD/MM/YYYY HH:mm') : '-'}
                        </span>
                      </div>
                    </div>
                  }
                />
              </List.Item>
            )
          }}
        />
      ) : (
        <Empty description="Không có sự cố" image={Empty.PRESENTED_IMAGE_SIMPLE} />
      )}
    </Card>
  )
}

export default IncidentsListCard
