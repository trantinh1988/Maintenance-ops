import { Empty } from 'antd'
import { CalendarOutlined, HomeOutlined, ToolOutlined } from '@ant-design/icons'
import MaintenanceMobileCard from '../../../Maintenance/components/mobile/MaintenanceMobileCard'
import { TONE } from '../../../../theme'
import { formatReturnDate, formatVnd, getRevenueDate, getRevenueTitle } from '../../utils'
import RepairChargeTag from '../../../repairs/components/RepairChargeTag'

const RevenueMobileList = ({ items = [], totalCost = 0, onOpen }) => {
  if (!items.length) {
    return <Empty description="Không có dữ liệu doanh thu sửa chữa" image={Empty.PRESENTED_IMAGE_SIMPLE} />
  }

  return (
    <div className="mnt-m-card-list">
      <div className="mnt-m-bulk-bar revenue-mobile-total">
        <span>Tổng thực thu (theo bộ lọc)</span>
        <strong>{formatVnd(totalCost)}</strong>
      </div>
      {items.map((record) => (
        <MaintenanceMobileCard
          key={record.id}
          borderColor={TONE.success.color}
          onClick={() => onOpen?.(record)}
        >
          <div className="mnt-m-card-header">
            <span className="mnt-m-card-title">{getRevenueTitle(record)}</span>
            <strong className="revenue-cost-cell">{formatVnd(record.actual_cost)}</strong>
          </div>
          <div className="mnt-m-card-subtitle">
            <RepairChargeTag record={record} className="repairs-charge-tag" />
            <HomeOutlined /> {record.building_name || '—'}
          </div>
          <div className="mnt-m-card-meta">
            <span>
              <ToolOutlined /> {record.equipment_name || record.system_type_name || '—'}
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
