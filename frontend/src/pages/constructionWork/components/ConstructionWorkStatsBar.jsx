import {
  CheckCircleOutlined,
  ClockCircleOutlined,
  CloseCircleOutlined,
  FieldTimeOutlined,
  SyncOutlined,
  WarningOutlined,
} from '@ant-design/icons'
import { CONSTRUCTION_STATUS_STATS } from '../../../utils/constructionWorkDisplayUtils'
import { StatCards } from '../../../components/ui'
import { TONE } from '../../../theme'

/** Thẻ trạng thái (tông theo statusTones) + nhóm cần xử lý (lọc ?due=) */
const DESKTOP_ITEMS = [
  { key: 'pending', label: 'Chờ thực hiện', tone: 'warning', icon: <ClockCircleOutlined /> },
  { key: 'in_progress', label: 'Đang làm', tone: 'info', icon: <SyncOutlined /> },
  { key: 'completed', label: 'Hoàn thành', tone: 'success', icon: <CheckCircleOutlined /> },
  { key: 'cancelled', label: 'Đã hủy', tone: 'neutral', icon: <CloseCircleOutlined /> },
  { key: 'overdue', label: 'Quá hạn', tone: 'danger', icon: <WarningOutlined />, alert: true },
  { key: 'late_start', label: 'Trễ bắt đầu', tone: 'warning', icon: <FieldTimeOutlined />, alert: true },
]

const ConstructionWorkStatsBar = ({
  statusCounts = {},
  activeStatus = null,
  onStatusClick,
  isMobile = false,
}) => {
  const items = CONSTRUCTION_STATUS_STATS.map(({ key, label, color, bg }) => ({
    key,
    label,
    color,
    bg,
    borderColor: `color-mix(in srgb, ${color} 20%, transparent)`,
    value: statusCounts[key] || 0,
  }))

  if (isMobile) {
    const total = items.reduce((sum, item) => sum + (Number(item.value) || 0), 0)
    const overdue = statusCounts.overdue || 0
    return (
      <div className="cw-compact-stats">
        <span className="cw-compact-stats__total">{total} CT</span>
        {items.map((item) => {
          const active = activeStatus != null && activeStatus === item.key
          return (
            <button
              key={item.key}
              type="button"
              className={`cw-compact-stats__chip${active ? ' is-active' : ''}`}
              style={{
                color: item.color,
                borderColor: active ? item.color : '#e2e8f0',
                background: active ? item.bg : 'var(--app-surface)',
              }}
              onClick={() => onStatusClick?.(item.key)}
            >
              <strong>{item.value}</strong>
              <span>{item.label}</span>
            </button>
          )
        })}
        {overdue > 0 && (
          <button
            type="button"
            className={`cw-compact-stats__chip${activeStatus === 'overdue' ? ' is-active' : ''}`}
            style={{
              color: TONE.danger.color,
              borderColor: activeStatus === 'overdue' ? TONE.danger.color : '#e2e8f0',
              background: activeStatus === 'overdue' ? TONE.danger.bg : 'var(--app-surface)',
            }}
            onClick={() => onStatusClick?.('overdue')}
          >
            <strong>{overdue}</strong>
            <span>Quá hạn</span>
          </button>
        )}
      </div>
    )
  }

  return (
    <StatCards
      activeKey={activeStatus}
      onItemClick={onStatusClick}
      items={DESKTOP_ITEMS.map((item) => {
        const value = statusCounts[item.key] || 0
        return {
          ...item,
          value,
          // Nhóm cảnh báo về xám khi không có việc nào
          tone: item.alert && !value ? 'neutral' : item.tone,
        }
      })}
    />
  )
}

export default ConstructionWorkStatsBar
