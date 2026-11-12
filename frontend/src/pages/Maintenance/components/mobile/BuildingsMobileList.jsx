import { Button, Checkbox, Empty, Spin, Tag } from 'antd'
import {
  EditOutlined,
  EnvironmentOutlined,
  HomeOutlined,
  RedoOutlined,
  ToolOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import { getMaintenanceScheduleStatus } from '../../utils'
import MaintenanceMobileCard from './MaintenanceMobileCard'

const STATUS_BORDER = {
  active: 'var(--c-tx-52c41a)',
  expired: '#ff4d4f',
  renewed: '#1677ff',
  inactive: 'var(--c-bg-bfbfbf)',
}

const BuildingsMobileList = ({
  items = [],
  loading = false,
  selectedRowKeys = [],
  setSelectedRowKeys,
  canEdit,
  canDelete,
  activeContractKeys,
  cyclesByMonths,
  onView,
  onEdit,
  onRenew,
}) => {
  if (loading && items.length === 0) {
    return (
      <div className="mnt-m-loading">
        <Spin />
      </div>
    )
  }

  if (!items.length) {
    return <Empty description="Không có công trình nào" image={Empty.PRESENTED_IMAGE_SIMPLE} />
  }

  return (
    <div className="mnt-m-card-list">
      {items.map((record) => {
        const status = getMaintenanceScheduleStatus(record, activeContractKeys)
        const borderColor = STATUS_BORDER[status.key] || 'var(--app-border-strong)'
        const selected = selectedRowKeys.includes(record.id)
        const cycleMonths = record.cycle_months
        const cycleFromMap =
          cyclesByMonths instanceof Map
            ? cyclesByMonths.get(Number(cycleMonths))
            : cyclesByMonths?.[cycleMonths]
        const cycleLabel =
          cycleFromMap?.ten_chu_ky ||
          (cycleMonths != null ? `${cycleMonths} tháng` : null)
        const endDate = record.next_maintenance_date
          ? dayjs(record.next_maintenance_date)
          : null
        const daysUntil =
          endDate && endDate.isValid() ? endDate.startOf('day').diff(dayjs().startOf('day'), 'day') : null
        const showRenew = status.key === 'expired' && canEdit

        return (
          <MaintenanceMobileCard
            key={record.id}
            borderColor={borderColor}
            selected={selected}
            onClick={() => onView?.(record)}
            actions={
              (canEdit || showRenew) && (
                <>
                  {showRenew && (
                    <Button type="text" size="small" icon={<RedoOutlined />} onClick={() => onRenew?.(record)}>
                      Gia hạn
                    </Button>
                  )}
                  {canEdit && (
                    <Button type="text" size="small" icon={<EditOutlined />} onClick={() => onEdit?.(record)}>
                      Sửa
                    </Button>
                  )}
                </>
              )
            }
          >
            <div className="mnt-m-card-top">
              {canDelete && (
                <Checkbox
                  className="mnt-m-card-check"
                  checked={selected}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => {
                    const checked = e.target.checked
                    setSelectedRowKeys?.((prev) =>
                      checked ? [...prev, record.id] : prev.filter((id) => id !== record.id)
                    )
                  }}
                />
              )}
              <div className="mnt-m-card-main">
                <div className="mnt-m-card-header">
                  <span className="mnt-m-card-title">
                    <HomeOutlined /> {record.building_name || '—'}
                  </span>
                  <Tag color={status.color} style={{ margin: 0 }}>
                    {status.label}
                  </Tag>
                </div>
                <div className="mnt-m-card-subtitle">
                  <ToolOutlined /> {record.system_type_name || '—'}
                </div>
                <div className="mnt-m-card-meta">
                  {(record.category_name || record.zone_name) && (
                    <span>
                      {record.category_name || '—'}
                      {record.zone_name ? (
                        <>
                          {' · '}
                          <EnvironmentOutlined /> {record.zone_name}
                        </>
                      ) : null}
                    </span>
                  )}
                  {cycleLabel && <span>Chu kỳ: {cycleLabel}</span>}
                  {endDate && endDate.isValid() && (
                    <span>
                      Hết hạn HĐ: {endDate.format('DD/MM/YYYY')}
                      {daysUntil != null && daysUntil >= 0 && daysUntil <= 7 && (
                        <Tag color="warning" style={{ marginLeft: 6 }}>
                          Còn {daysUntil} ngày
                        </Tag>
                      )}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </MaintenanceMobileCard>
        )
      })}
    </div>
  )
}

export default BuildingsMobileList
