import { Card, List, Badge, Button, Space, Spin, Empty, Tag } from 'antd'
import { CalendarOutlined, RightOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { useNavigate } from 'react-router-dom'
import {
  getScheduleTaskStatusDisplay,
  WORK_TYPE_COLORS,
  WORK_TYPE_LABELS,
  renderScheduleStatusTag,
} from '../utils/statusLabels'
import { formatNameWithShift } from '../../assignments/staffingUtils'

const ScheduleTodayCard = ({
  items = [],
  total = 0,
  loading,
  pagination,
  onPaginationChange,
  onItemClick,
}) => {
  const navigate = useNavigate()

  return (
    <Card
      className="dashboard-list-card fade-in"
      title={
        <Space>
          <CalendarOutlined style={{ color: '#1890ff' }} />
          <span>Lịch công tác</span>
          <Badge count={total} style={{ backgroundColor: '#1890ff' }} />
        </Space>
      }
      extra={
        <Button type="link" onClick={() => navigate('/reports/employee')}>
          Xem tất cả <RightOutlined />
        </Button>
      }
    >
      {loading ? (
        <div style={{ textAlign: 'center', padding: '24px 0' }}>
          <Spin tip="Đang tải lịch công tác..." />
        </div>
      ) : items.length > 0 ? (
        <>
          <List
            dataSource={items}
            renderItem={(item) => {
              const { label: statusLabel, tagColor: statusTagColor, borderColor: color } =
                getScheduleTaskStatusDisplay(item.work_type, item.status)

              const startDt = item.incident_execution_datetime || item.execution_date
              const endDt = item.incident_end_datetime || item.end_date
              const hasTime = startDt && String(startDt).includes('T')
              const dateDisplay = hasTime && startDt
                ? `${dayjs(startDt).format('DD/MM/YYYY')} | ${dayjs(startDt).format('HH:mm')}${endDt ? `-${dayjs(endDt).format('HH:mm')}` : ''}`
                : (item.execution_date ? dayjs(item.execution_date).format('DD/MM/YYYY') : '-')

              const systemDisplay = Array.isArray(item.system_type_names) && item.system_type_names.length > 0
                ? item.system_type_names.join(', ')
                : '-'

              return (
                <List.Item
                  className="dashboard-list-item"
                  style={{
                    borderLeft: `4px solid ${color}`,
                    background: `linear-gradient(90deg, ${color}08 0%, #fff 100%)`,
                  }}
                  onClick={() => onItemClick?.(item)}
                >
                  <List.Item.Meta
                    title={
                      <div style={{ fontWeight: 600, marginBottom: 4 }}>
                        {item.building_name || '-'}
                      </div>
                    }
                    description={
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 4, fontSize: 13, color: '#666' }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                            <Tag color={WORK_TYPE_COLORS[item.work_type] || 'default'} style={{ margin: 0 }}>
                              {WORK_TYPE_LABELS[item.work_type] || item.work_type || '-'}
                            </Tag>
                            {item.so_thu_tu_dot ? <span>{` - Đợt (${item.so_thu_tu_dot})`}</span> : null}
                          </span>
                          <span style={{ color: '#bbb' }}>|</span>
                          <span>{systemDisplay}</span>
                          <span style={{ color: '#bbb' }}>|</span>
                          {renderScheduleStatusTag(statusLabel, statusTagColor)}
                        </div>
                        <div style={{ fontSize: 12, color: '#999', marginBottom: 4 }}>
                          {dateDisplay}
                        </div>
                        {item.user_names && item.user_names.length > 0 && (
                          <div style={{ fontSize: 12, color: '#666', fontWeight: 500 }}>
                            Nhân viên:{' '}
                            {item.user_names
                              .map((u) =>
                                typeof u === 'string'
                                  ? u
                                  : formatNameWithShift(u?.user_name ?? u, u?.shift),
                              )
                              .filter(Boolean)
                              .join(', ')}
                          </div>
                        )}
                      </div>
                    }
                  />
                </List.Item>
              )
            }}
          />
          {total > pagination.pageSize && (
            <div className="dashboard-list-pagination">
              <span style={{ fontSize: 12, color: '#666' }}>
                {(pagination.current - 1) * pagination.pageSize + 1}-
                {Math.min(pagination.current * pagination.pageSize, total)} / {total}
              </span>
              <Space size="small">
                <Button
                  size="small"
                  disabled={pagination.current <= 1}
                  onClick={() => onPaginationChange?.({ ...pagination, current: pagination.current - 1 })}
                >
                  Trước
                </Button>
                <Button
                  size="small"
                  disabled={pagination.current >= Math.ceil(total / pagination.pageSize)}
                  onClick={() => onPaginationChange?.({ ...pagination, current: pagination.current + 1 })}
                >
                  Sau
                </Button>
              </Space>
            </div>
          )}
        </>
      ) : (
        <Empty
          description={
            <div>
              <div>Không có lịch công tác</div>
              <div style={{ fontSize: 12, color: '#999', marginTop: 8 }}>
                {dayjs().format('DD/MM/YYYY')}
              </div>
            </div>
          }
          image={Empty.PRESENTED_IMAGE_SIMPLE}
        />
      )}
    </Card>
  )
}

export default ScheduleTodayCard
