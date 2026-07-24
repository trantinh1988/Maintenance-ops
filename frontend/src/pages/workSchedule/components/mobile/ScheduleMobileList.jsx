import { Button, Empty, Tag } from 'antd'
import {
  EditOutlined,
  EyeOutlined,
  FieldTimeOutlined,
  HomeOutlined,
  TeamOutlined,
  ToolOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import MaintenanceMobileCard from '../../../Maintenance/components/mobile/MaintenanceMobileCard'
import { formatNameWithShift } from '../../../assignments/staffingUtils'
import { formatDateRange } from '../../../../utils/constructionWorkDisplayUtils'
import {
  STATUS_COLORS,
  STATUS_LABELS,
  WORK_TYPE_COLORS,
  WORK_TYPE_LABELS,
} from '../../constants'

const STATUS_BORDER = {
  completed: '#52c41a',
  done: '#52c41a',
  returned: '#52c41a',
  accepted: '#52c41a',
  in_progress: '#1677ff',
  active: '#1677ff',
  received: '#13c2c2',
  pending: '#faad14',
  paused: '#fa8c16',
  cancelled: '#bfbfbf',
  planning: '#d9d9d9',
  pending_acceptance: '#faad14',
  closed: '#bfbfbf',
}

/** Extract employee display names — mirrors getReportColumns extractEmployeeNames */
function extractEmployeeNames(record) {
  const userNamesArray = record.user_names || []
  if (Array.isArray(userNamesArray) && userNamesArray.length > 0) {
    return userNamesArray
      .map((u) => {
        if (typeof u === 'object' && u !== null && u.user_name) {
          return formatNameWithShift(u.user_name, u.shift)
        }
        if (typeof u === 'string' && u.trim()) return u.trim()
        return null
      })
      .filter(Boolean)
  }
  if (record.user_name && typeof record.user_name === 'string') {
    return record.user_name.split(',').map((n) => n.trim()).filter(Boolean)
  }
  return []
}

/** Date label — mirrors Thời gian column in getReportColumns */
function formatScheduleDate(record) {
  const date = record.execution_date
  if (!date) return '—'
  const showTime =
    record.work_type === 'incident'
    || record.work_type === 'repair'
    || record.work_type === 'maintenance'
    || record.work_type === 'construction'
    || record.work_type === 'project'
  const startDt = record.incident_execution_datetime || (showTime ? record.execution_date : null)
  const endDt = record.incident_end_datetime || (showTime ? record.end_date : null)
  const hasTime =
    showTime
    && (startDt || endDt)
    && (String(startDt || '').includes('T') || String(endDt || '').includes('T'))
  if (hasTime) return formatDateRange(startDt || date, endDt)
  return dayjs(date).format('DD/MM/YYYY')
}

function systemsLabel(record) {
  const systems =
    Array.isArray(record.system_type_names) && record.system_type_names.length
      ? record.system_type_names
      : (record.system_type_name ? [record.system_type_name] : [])
  return systems.length ? systems.join(', ') : null
}

function dotsLabel(record) {
  const dots =
    Array.isArray(record.so_thu_tu_dot_list) && record.so_thu_tu_dot_list.length > 0
      ? record.so_thu_tu_dot_list
      : (record.so_thu_tu_dot != null ? [record.so_thu_tu_dot] : [])
  if (!dots.length) return null
  return dots.length === 1 ? `Đợt ${dots[0]}` : `Đợt ${dots.join(',')}`
}

/**
 * Mobile card list for Lịch công tác (employee report rows).
 * Field mapping aligned with displayReportData / getReportColumns.
 */
const ScheduleMobileList = ({
  items = [],
  loading = false,
  onView,
  onEdit,
}) => {
  if (!loading && !items.length) {
    return <Empty description="Không có dữ liệu báo cáo" image={Empty.PRESENTED_IMAGE_SIMPLE} />
  }

  return (
    <div className="mnt-m-card-list">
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
                {onEdit && (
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
            <div className="mnt-m-card-subtitle">
              <TeamOutlined /> {names.length ? names.join(', ') : 'Chưa phân công'}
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
