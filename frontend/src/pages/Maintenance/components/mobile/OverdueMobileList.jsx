import { Button, Empty, Spin, Tag } from 'antd'
import { CalendarOutlined, EyeOutlined, HomeOutlined, ToolOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { formatOverdueDaysLabel } from '../../utils'
import MaintenanceMobileCard from './MaintenanceMobileCard'

const getOverdueBorder = (days) => {
  if (days == null) return '#ff4d4f'
  if (days < 7) return '#ff7875'
  if (days <= 30) return '#ff4d4f'
  return '#cf1322'
}

const OverdueMobileList = ({ items = [], loading = false, onView }) => {
  if (loading && items.length === 0) {
    return (
      <div className="mnt-m-loading">
        <Spin />
      </div>
    )
  }

  if (!items.length) {
    return <Empty description="Không có đợt bảo trì nào quá hạn" image={Empty.PRESENTED_IMAGE_SIMPLE} />
  }

  return (
    <div className="mnt-m-card-list">
      {items.map((record) => {
        const days = record.daysOverdue || 0
        const key = `${record.schedule_id}-${record.so_thu_tu_dot}`

        return (
          <MaintenanceMobileCard
            key={key}
            borderColor={getOverdueBorder(days)}
            onClick={() => onView?.(record)}
            actions={
              <Button type="text" size="small" icon={<EyeOutlined />} onClick={() => onView?.(record)}>
                Chi tiết
              </Button>
            }
          >
            <div className="mnt-m-card-header">
              <span className="mnt-m-card-title">
                <HomeOutlined /> {record.building_name || '—'}
              </span>
              <Tag color="error" style={{ margin: 0 }}>
                {formatOverdueDaysLabel(days)}
              </Tag>
            </div>
            <div className="mnt-m-card-subtitle">
              <ToolOutlined /> {record.system_type_name || '—'}
            </div>
            <div className="mnt-m-card-meta">
              {record.category_name && <span>{record.category_name}</span>}
              <span>
                {record.so_thu_tu_dot != null ? `Đợt ${record.so_thu_tu_dot}` : '—'}
                {record.cycle_months != null ? ` · ${record.cycle_months} tháng` : ''}
              </span>
              {record.ngay_du_kien && (
                <span>
                  <CalendarOutlined /> Dự kiến: {dayjs(record.ngay_du_kien).format('DD/MM/YYYY')}
                </span>
              )}
            </div>
          </MaintenanceMobileCard>
        )
      })}
    </div>
  )
}

export default OverdueMobileList
