import {
  AlertOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  ClockCircleOutlined,
  SyncOutlined,
} from '@ant-design/icons'
import { INCIDENT_STATUS_LABELS } from '../../../constants/incidentRepairLabels'
import { INCIDENT_STATUS_HEX } from '../utils'

const CARD_DEFS = [
  { key: 'all', title: 'Tổng', color: '#0958d9', icon: AlertOutlined, status: null },
  {
    key: 'open',
    title: INCIDENT_STATUS_LABELS.open,
    color: INCIDENT_STATUS_HEX.open,
    icon: AlertOutlined,
    status: 'open',
  },
  {
    key: 'pending',
    title: INCIDENT_STATUS_LABELS.pending,
    color: INCIDENT_STATUS_HEX.pending,
    icon: ClockCircleOutlined,
    status: 'pending',
    // KPI: cộng luôn legacy transferred
    statusKeys: ['pending', 'transferred'],
  },
  {
    key: 'in_progress',
    title: INCIDENT_STATUS_LABELS.in_progress,
    color: INCIDENT_STATUS_HEX.in_progress,
    icon: SyncOutlined,
    status: 'in_progress',
  },
  {
    key: 'resolved',
    title: INCIDENT_STATUS_LABELS.resolved,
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
]

export default function IncidentStatusStrip({
  kpi,
  loading = false,
  activeStatus = null,
  onSelectStatus,
}) {
  const byStatus = kpi?.by_status || {}
  const total = kpi?.total ?? Object.values(byStatus).reduce((s, n) => s + (n || 0), 0)

  const chipValue = (def) => {
    if (def.status == null) return total
    if (Array.isArray(def.statusKeys)) {
      return def.statusKeys.reduce((sum, key) => sum + (byStatus[key] || 0), 0)
    }
    return byStatus[def.status] || 0
  }

  const isActive = (def) => {
    if (def.status == null) return !activeStatus || activeStatus === 'all'
    if (def.status === 'pending' && activeStatus === 'transferred') return true
    return activeStatus === def.status
  }

  return (
    <div className="incidents-status-strip">
      {CARD_DEFS.map((def) => {
        const Icon = def.icon
        const value = chipValue(def)
        const active = isActive(def)
        return (
          <button
            key={def.key}
            type="button"
            className={`incidents-status-chip${active ? ' is-active' : ''}`}
            style={{ '--chip-color': def.color }}
            disabled={loading}
            onClick={() => onSelectStatus?.(def.status)}
          >
            <span className="incidents-status-chip-icon">
              <Icon />
            </span>
            <span className="incidents-status-chip-meta">
              <span className="incidents-status-chip-label">{def.title}</span>
              <span className="incidents-status-chip-value">{value}</span>
            </span>
          </button>
        )
      })}
    </div>
  )
}
