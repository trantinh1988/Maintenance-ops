import { Empty, Tag } from 'antd'
import { CalendarOutlined, HomeOutlined, ToolOutlined } from '@ant-design/icons'
import MaintenanceMobileCard from '../../../Maintenance/components/mobile/MaintenanceMobileCard'
import { formatReturnDate, formatVnd, getRevenueDate, getRevenueTitle } from '../../utils'
import { isChargeableRepair } from '../../../repairs/utils'

const RevenueMobileList = ({ items = [], totalCost = 0 }) => {
  if (!items.length) {
    return <Empty description="Không có dữ liệu doanh thu sửa chữa" image={Empty.PRESENTED_IMAGE_SIMPLE} />
  }

  return (
    <div className="mnt-m-card-list">
      <div className="mnt-m-bulk-bar" style={{ background: '#f6ffed', borderColor: '#b7eb8f' }}>
        <span>Tổng chi phí (theo bộ lọc)</span>
        <strong style={{ color: '#389e0d' }}>{formatVnd(totalCost)}</strong>
      </div>
      {items.map((record) => (
        <MaintenanceMobileCard
          key={record.id}
          className={isChargeableRepair(record) ? 'task-card-chargeable' : ''}
          borderColor="#52c41a"
        >
          <div className="mnt-m-card-header">
            <span className="mnt-m-card-title">{getRevenueTitle(record)}</span>
            <Tag color="green" style={{ margin: 0 }}>
              {formatVnd(record.actual_cost)}
            </Tag>
          </div>
          <div className="mnt-m-card-subtitle">
            <HomeOutlined /> {record.building_name || record.equipment?.building?.name || '—'}
          </div>
          <div className="mnt-m-card-meta">
            <span>
              <ToolOutlined />{' '}
              {record.equipment_name || record.equipment?.name || record.system_type_name || '—'}
            </span>
            <span>
              <CalendarOutlined /> {formatReturnDate(getRevenueDate(record))}
            </span>
          </div>
        </MaintenanceMobileCard>
      ))}
    </div>
  )
}

export default RevenueMobileList
