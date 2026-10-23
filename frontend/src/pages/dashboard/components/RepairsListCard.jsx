import { Card, List, Badge, Button, Space, Spin, Empty } from 'antd'
import { ToolOutlined, RightOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { useNavigate } from 'react-router-dom'
import {
  getRepairTaskTitle,
  renderRepairStatusTag,
  renderRepairWarrantyTag,
} from '../utils/statusLabels'

const RepairsListCard = ({ items = [], loading, onItemClick }) => {
  const navigate = useNavigate()

  return (
    <Card
      className="dashboard-list-card fade-in"
      title={
        <Space>
          <ToolOutlined style={{ color: '#1677ff' }} />
          <span>Danh sách sửa chữa</span>
          <Badge count={items.length} style={{ backgroundColor: '#1677ff' }} />
        </Space>
      }
      extra={
        <Button type="link" onClick={() => navigate('/repairs')}>
          Xem tất cả <RightOutlined />
        </Button>
      }
    >
      {loading ? (
        <div style={{ textAlign: 'center', padding: '24px 0' }}>
          <Spin tip="Đang tải sửa chữa..." />
        </div>
      ) : items.length > 0 ? (
        <List
          dataSource={items}
          renderItem={(item) => {
            const title = getRepairTaskTitle(item)
            const buildingName =
              item?.equipment_building_name_display ||
              item?.building_name ||
              item?.equipment?.building_name ||
              '-'
            const systemTypeName =
              item?.equipment_system_type_name_display ||
              item?.system_type_name ||
              item?.equipment?.system_type_name ||
              '-'
            const createdAt = item?.created_at || item?.receive_date || null

            return (
              <List.Item
                className="dashboard-list-item"
                style={{
                  borderLeft: '4px solid #1677ff',
                  background: 'linear-gradient(90deg, #1677ff08 0%, #fff 100%)',
                }}
                onClick={() => onItemClick?.(item.id)}
              >
                <List.Item.Meta
                  title={<div style={{ fontWeight: 600, marginBottom: 4 }}>{title}</div>}
                  description={
                    <div>
                      <div style={{ fontSize: 13, color: '#666', marginBottom: 4 }}>
                        {buildingName} • {systemTypeName}
                      </div>
                      {item?.assigned_to_names?.length > 0 && (
                        <div style={{ fontSize: 12, color: '#555', marginBottom: 4 }}>
                          Người xử lý:{' '}
                          {Array.isArray(item.assigned_to_names)
                            ? item.assigned_to_names.join(', ')
                            : item.assigned_to_names}
                        </div>
                      )}
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        {item.status && renderRepairStatusTag(item.status)}
                        {item.warranty_status && renderRepairWarrantyTag(item.warranty_status)}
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
        <Empty description="Không có sửa chữa" image={Empty.PRESENTED_IMAGE_SIMPLE} />
      )}
    </Card>
  )
}

export default RepairsListCard
