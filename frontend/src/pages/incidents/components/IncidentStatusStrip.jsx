import {
  AlertOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  SwapOutlined,
  SyncOutlined,
} from '@ant-design/icons'
import { INCIDENT_STATUS_LABELS } from '../../../constants/incidentRepairLabels'
import { INCIDENT_STATUS_HEX } from '../utils'

const CARD_DEFS = [
  { key: 'all', title: 'Tổng', color: '#0958d9', icon: AlertOutlined, status: null },
  { key: 'open', title: INCIDENT_STATUS_LABELS.open, color: INCIDENT_STATUS_HEX.open, icon: AlertOutlined, status: 'open' },
  {
    key: 'in_progress',
    title: 'Đang XL',
    color: INCIDENT_STATUS_HEX.in_progress,
    icon: SyncOutlined,
    status: 'in_progress',
  },
  {
    key: 'resolved',
    title: 'Đã XL',
    color: INCIDENT_STATUS_HEX.resolved,
    icon: CheckCircleOutlined,
    status: 'resolved',
  },
  {
    key: 'closed',
    title: INCIDENT_STATUS_LABELS.closed,
    color: INCIDENT_STATUS_HEX.closed,
    icon: CloseCircleOutlined,
    status: 'closed',
  },
  {
    key: 'transferred',
    title: 'Chuyển',
    color: INCIDENT_STATUS_HEX.transferred,
    icon: SwapOutlined,
    status: 'transferred',
  },
]

export default function IncidentStatusStrip({
  kpi,
  loading = false,
  activeStatus = null,
  onSelectStatus,
}) {
  const byStatus = kpi?.by_status || {}
  const total = kpi?.total ?? Object.values(byStatus).reduce((sum, n) => sum + (Number(n) || 0), 0)

  return (
    <div className="incidents-status-strip" role="toolbar" aria-label="Lọc nhanh theo trạng thái">
      {CARD_DEFS.map(({ key, title, color, icon: Icon, status }) => {
        const value = status == null ? total : byStatus[status] ?? 0
        const isActive = status == null ? !activeStatus : activeStatus === status
        return (
          <button
            key={key}
            type="button"
            className={`incidents-status-chip${isActive ? ' is-active' : ''}`}
            style={{ '--chip-color': color }}
            onClick={() => onSelectStatus?.(status)}
            disabled={loading}
            aria-pressed={isActive}
          >
            <span className="incidents-status-chip-icon">
              <Icon />
            </span>
            <span className="incidents-status-chip-meta">
              <span className="incidents-status-chip-label">{title}</span>
              <span className="incidents-status-chip-value">{loading ? '…' : value}</span>
            </span>
          </button>
        )
      })}
    </div>
  )
}
