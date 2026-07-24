import { Empty, Spin, Tag } from 'antd'
import { CalendarOutlined, HomeOutlined, ToolOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { formatDueDaysLabel } from '../../utils'
import MaintenanceMobileCard from './MaintenanceMobileCard'

const getDueBorder = (daysUntil) => {
  if (daysUntil == null) return '#faad14'
  if (daysUntil <= 7) return '#ff4d4f'
  if (daysUntil <= 14) return '#ff7a45'
  return '#faad14'
}

const getDueTagColor = (daysUntil) => {
  if (daysUntil == null) return 'default'
  if (daysUntil <= 7) return 'error'
  if (daysUntil <= 15) return 'warning'
  return 'default'
}

const resolveDueDate = (record) => {
  if (record.ngay_toi_han) return dayjs(record.ngay_toi_han)
  if (record.ngay_bat_dau_dot_cu) {
    const cycleMonths = record.chu_ky_thang || record.cycle_months || 3
    return dayjs(record.ngay_bat_dau_dot_cu).add(cycleMonths, 'month')
  }
  return null
}

const DueMobileList = ({ items = [], loading = false, onView }) => {
  if (loading && items.length === 0) {
    return (
      <div className="mnt-m-loading">
        <Spin />
      </div>
    )
  }

  if (!items.length) {
    return <Empty description="Không có đợt bảo trì nào tới hạn" image={Empty.PRESENTED_IMAGE_SIMPLE} />
  }

  return (
    <div className="mnt-m-card-list">
      {items.map((record, index) => {
        const dueDate = resolveDueDate(record)
        const daysUntil = record.daysUntil
        const key = `${record.building_id || record.building_name}-${record.system_type_id || record.system_type_name}-${record.ngay_toi_han || record.dueDate || index}`

        return (
          <MaintenanceMobileCard
            key={key}
            borderColor={getDueBorder(daysUntil)}
            onClick={() => onView?.(record)}
          >
            <div className="mnt-m-card-header">
              <span className="mnt-m-card-title">
                <HomeOutlined /> {record.building_name || '—'}
              </span>
              {daysUntil !== undefined && (
                <Tag color={getDueTagColor(daysUntil)} style={{ margin: 0 }}>
                  {formatDueDaysLabel(daysUntil)}
                </Tag>
              )}
            </div>
            <div className="mnt-m-card-subtitle">
              <ToolOutlined /> {record.system_type_name || '—'}
            </div>
            <div className="mnt-m-card-meta">
              {(record.category_name || record.zone_name) && (
                <span>
                  {[record.category_name, record.zone_name].filter(Boolean).join(' · ')}
                </span>
              )}
              {record.ngay_bat_dau_dot_cu && (
                <span>
                  <CalendarOutlined /> Đợt cũ: {dayjs(record.ngay_bat_dau_dot_cu).format('DD/MM/YYYY')}
                </span>
              )}
              {dueDate && dueDate.isValid() && (
                <span>
                  <CalendarOutlined /> Đến hạn: {dueDate.format('DD/MM/YYYY')}
                </span>
              )}
            </div>
          </MaintenanceMobileCard>
        )
      })}
    </div>
  )
}

export default DueMobileList
