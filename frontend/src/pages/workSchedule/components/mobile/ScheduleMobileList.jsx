import { Button, Empty, Tag } from 'antd'
import {
  EditOutlined,
  EyeOutlined,
  FieldTimeOutlined,
  HomeOutlined,
  TeamOutlined,
  ToolOutlined,
} from '@ant-design/icons'
import MaintenanceMobileCard from '../../../Maintenance/components/mobile/MaintenanceMobileCard'
import {
  STATUS_COLORS,
  STATUS_LABELS,
  WORK_TYPE_COLORS,
  WORK_TYPE_LABELS,
} from '../../constants'
import {
  STATUS_BORDER,
  dotsLabel,
  extractEmployeeNames,
  formatScheduleDate,
  systemsLabel,
} from '../../utils/scheduleDisplayHelpers'

/**
 * Mobile card list for Lịch công tác (employee report rows).
 * Field mapping aligned with displayReportData / ScheduleDesktopList.
 */
const ScheduleMobileList = ({
  items = [],
  loading = false,
  onView,
  onEdit,
  canEditRecord,
}) => {
  if (!loading && !items.length) {
    return <Empty description="Không có dữ liệu báo cáo" image={Empty.PRESENTED_IMAGE_SIMPLE} />
  }

  return (
    <div className="mnt-m-card-list ws-mobile-list">
      {items.map((record) => {
        const names = extractEmployeeNames(record)
        const status = record.status || 'pending'
        const workType = record.work_type
        const systems = systemsLabel(record)
        const dots = dotsLabel(record)
        const dateLabel = formatScheduleDate(record)

        return (
          <MaintenanceMobileCard
            key={record.id}
            borderColor={STATUS_BORDER[status] || '#d9d9d9'}
            onClick={() => onView?.(record)}
            actions={
              <>
                <Button type="text" size="small" icon={<EyeOutlined />} onClick={() => onView?.(record)}>
                  Chi tiết
                </Button>
                {onEdit && (!canEditRecord || canEditRecord(record)) && (
                  <Button type="text" size="small" icon={<EditOutlined />} onClick={() => onEdit(record)}>
                    NV
                  </Button>
                )}
              </>
            }
          >
            <div className="mnt-m-card-header">
              <span className="mnt-m-card-title">
                <HomeOutlined /> {record.building_name || '—'}
              </span>
              <Tag color={STATUS_COLORS[status]} style={{ margin: 0 }}>
                {STATUS_LABELS[status] || status}
              </Tag>
            </div>
            <div className="mnt-m-card-subtitle ws-mobile-staff">
              <TeamOutlined />
              <span>
                {names.length
                  ? names.length <= 3
                    ? names.join(', ')
                    : `${names.slice(0, 3).join(', ')} +${names.length - 3}`
                  : 'Chưa phân công'}
              </span>
            </div>
            <div className="mnt-m-card-meta">
              <span>
                {workType ? (
                  <Tag color={WORK_TYPE_COLORS[workType]} style={{ margin: 0 }}>
                    {WORK_TYPE_LABELS[workType] || workType}
                  </Tag>
                ) : null}
                {' '}
                {dateLabel}
                {record.is_overtime ? (
                  <>
                    {' '}
                    <Tag color="purple" icon={<FieldTimeOutlined />} style={{ margin: 0 }}>OT</Tag>
                  </>
                ) : null}
              </span>
              {(systems || dots) && (
                <span>
                  {systems ? <><ToolOutlined /> {systems}</> : null}
                  {systems && dots ? ' · ' : null}
                  {dots}
                </span>
              )}
            </div>
          </MaintenanceMobileCard>
        )
      })}
    </div>
  )
}

export default ScheduleMobileList
